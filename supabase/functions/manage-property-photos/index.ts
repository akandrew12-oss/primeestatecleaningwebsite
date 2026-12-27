import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxBytes = 8 * 1024 * 1024;
const bucket = "prime-property-photos";

function imageExtension(type: string) {
  return type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : "webp";
}

function validImageBytes(bytes: Uint8Array, type: string) {
  if (type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  if (type === "image/webp") return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json({ error: "Photo service is not configured." }, 500);

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "Sign in is required." }, 401);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json({ error: "Your sign-in has expired. Please sign in again." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: staff, error: staffError } = await admin
      .from("prime_staff").select("role,active").eq("user_id", userData.user.id).maybeSingle();
    if (staffError || !staff?.active || !["owner", "editor"].includes(staff.role)) {
      return json({ error: "You are not authorised to manage property photos." }, 403);
    }

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const propertyId = String(form.get("property_id") || "");
      if (!/^[0-9a-f-]{36}$/i.test(propertyId)) return json({ error: "Choose a valid property." }, 400);
      const files = form.getAll("photos").filter((v): v is File => v instanceof File);
      if (!files.length || files.length > 10) return json({ error: "Select between 1 and 10 photos per upload." }, 400);

      const { data: property, error: propertyError } = await admin
        .from("properties").select("id").eq("id", propertyId).maybeSingle();
      if (propertyError || !property) return json({ error: "Property not found." }, 404);

      const { count, error: countError } = await admin
        .from("property_photos").select("id", { count: "exact", head: true }).eq("property_id", propertyId);
      if (countError) return json({ error: "Could not check the current photo count." }, 500);
      if ((count || 0) + files.length > 10) return json({ error: `This property has ${count || 0} photos. You can add ${10 - (count || 0)} more.` }, 400);

      const uploaded: Array<{ id: string; path: string }> = [];
      for (const file of files) {
        if (!allowedTypes.has(file.type) || file.size <= 0 || file.size > maxBytes) {
          await admin.storage.from(bucket).remove(uploaded.map(x => x.path));
          return json({ error: "Each photo must be JPG, PNG or WebP and no larger than 8 MB." }, 400);
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!validImageBytes(bytes, file.type)) {
          await admin.storage.from(bucket).remove(uploaded.map(x => x.path));
          return json({ error: "A selected file does not contain a valid JPG, PNG or WebP image." }, 400);
        }
        const path = `${propertyId}/${crypto.randomUUID()}.${imageExtension(file.type)}`;
        const { error: uploadError } = await admin.storage.from(bucket).upload(path, bytes, {
          contentType: file.type, upsert: false, cacheControl: "31536000",
        });
        if (uploadError) {
          await admin.storage.from(bucket).remove(uploaded.map(x => x.path));
          return json({ error: "A photo could not be uploaded. Please try again." }, 500);
        }
        const { data: lastPhoto } = await admin.from("property_photos")
          .select("display_order").eq("property_id", propertyId)
          .order("display_order", { ascending: false }).limit(1).maybeSingle();
        const nextOrder = (lastPhoto?.display_order ?? -1) + 1;
        const { data: inserted, error: insertError } = await admin.from("property_photos")
          .insert({ property_id: propertyId, storage_path: path, alt_text: file.name.slice(0, 180), display_order: nextOrder })
          .select("id,storage_path").single();
        if (insertError) {
          await admin.storage.from(bucket).remove([...uploaded.map(x => x.path), path]);
          return json({ error: insertError.message.includes("no more than 10") ? insertError.message : "Photo details could not be saved." }, 400);
        }
        uploaded.push({ id: inserted.id, path: inserted.storage_path });
      }
      return json({ uploaded: uploaded.length });
    }

    const body = await req.json();
    if (body.action === "delete") {
      const photoId = String(body.photo_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(photoId)) return json({ error: "Invalid photo." }, 400);
      const { data: photo, error: photoError } = await admin.from("property_photos")
        .select("id,storage_path").eq("id", photoId).maybeSingle();
      if (photoError || !photo) return json({ error: "Photo not found." }, 404);
      const { error: removeError } = await admin.storage.from(bucket).remove([photo.storage_path]);
      if (removeError) return json({ error: "The image could not be removed from storage." }, 500);
      const { error: deleteError } = await admin.from("property_photos").delete().eq("id", photoId);
      if (deleteError) return json({ error: "The image file was removed, but its photo record needs administrator attention." }, 500);
      return json({ deleted: true });
    }
    return json({ error: "Unsupported photo operation." }, 400);
  } catch (_error) {
    return json({ error: "The photo request could not be completed. Please try again." }, 500);
  }
});
