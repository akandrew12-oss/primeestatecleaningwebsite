import { createClient } from "npm:@supabase/supabase-js@2.49.1";

function corsHeaders(req: Request) {
  // Reflect the exact headers requested by the browser during preflight.
  // This avoids SDK-version-specific x-supabase-* headers being blocked.
  const requestedHeaders = req.headers.get("access-control-request-headers");
  return {
    "Access-Control-Allow-Origin": req.headers.get("origin") || "*",
    "Access-Control-Allow-Headers": requestedHeaders || "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin, Access-Control-Request-Headers",
  };
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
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
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anonKey) return json(req, { error: "Photo service is not configured." }, 500);

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json(req, { error: "Sign in is required." }, 401);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) return json(req, { error: "Your sign-in has expired. Please sign in again." }, 401);

    // All database and storage operations use the authenticated staff session.
    // Row-level security enforces staff permissions; no service-role key is needed.
    // Check staff membership with the caller's authenticated client.
    // This uses the same own-membership RLS policy as the working dashboard.
    const { data: staff, error: staffError } = await userClient
      .from("prime_staff").select("role,active").eq("user_id", userData.user.id).maybeSingle();
    if (staffError || !staff?.active || !["owner", "website_admin"].includes(staff.role)) {
      return json(req, { error: "You are not authorised to manage property photos." }, 403);
    }

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const propertyId = String(form.get("property_id") || "");
      if (!/^[0-9a-f-]{36}$/i.test(propertyId)) return json(req, { error: "Choose a valid property." }, 400);
      const files = form.getAll("photos").filter((v): v is File => v instanceof File);
      if (!files.length || files.length > 10) return json(req, { error: "Select between 1 and 10 photos per upload." }, 400);

      // Verify the property through the signed-in staff session. Staff already
      // have read access to their own property records under the dashboard RLS policy.
      // This avoids treating service-role configuration/query failures as a missing row.
      const { data: property, error: propertyError } = await userClient
        .from("properties").select("id").eq("id", propertyId).maybeSingle();
      if (propertyError) {
        console.error("Property verification failed:", propertyError.message);
        return json(req, { error: "Could not verify this property in the database. Please refresh the dashboard and try again." }, 500);
      }
      if (!property) return json(req, { error: "This property record was not found. Please reopen it from the Properties list and try again." }, 404);

      const { count, error: countError } = await userClient
        .from("property_photos").select("id", { count: "exact", head: true }).eq("property_id", propertyId);
      if (countError) return json(req, { error: "Could not check the current photo count." }, 500);
      if ((count || 0) + files.length > 10) return json(req, { error: `This property has ${count || 0} photos. You can add ${10 - (count || 0)} more.` }, 400);

      const uploaded: Array<{ id: string; path: string }> = [];
      for (const file of files) {
        if (!allowedTypes.has(file.type) || file.size <= 0 || file.size > maxBytes) {
          await userClient.storage.from(bucket).remove(uploaded.map(x => x.path));
          return json(req, { error: "Each photo must be JPG, PNG or WebP and no larger than 8 MB." }, 400);
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!validImageBytes(bytes, file.type)) {
          await userClient.storage.from(bucket).remove(uploaded.map(x => x.path));
          return json(req, { error: "A selected file does not contain a valid JPG, PNG or WebP image." }, 400);
        }
        const path = `${propertyId}/${crypto.randomUUID()}.${imageExtension(file.type)}`;
        const { error: uploadError } = await userClient.storage.from(bucket).upload(path, bytes, {
          contentType: file.type, upsert: false, cacheControl: "31536000",
        });
        if (uploadError) {
          await userClient.storage.from(bucket).remove(uploaded.map(x => x.path));
          return json(req, { error: "A photo could not be uploaded. Please try again." }, 500);
        }
        const { data: lastPhoto } = await userClient.from("property_photos")
          .select("display_order").eq("property_id", propertyId)
          .order("display_order", { ascending: false }).limit(1).maybeSingle();
        const nextOrder = (lastPhoto?.display_order ?? -1) + 1;
        const { data: inserted, error: insertError } = await userClient.from("property_photos")
          .insert({ property_id: propertyId, storage_path: path, alt_text: file.name.slice(0, 180), display_order: nextOrder })
          .select("id,storage_path").single();
        if (insertError) {
          await userClient.storage.from(bucket).remove([...uploaded.map(x => x.path), path]);
          return json(req, { error: insertError.message.includes("no more than 10") ? insertError.message : "Photo details could not be saved." }, 400);
        }
        uploaded.push({ id: inserted.id, path: inserted.storage_path });
      }
      return json(req, { uploaded: uploaded.length });
    }

    const body = await req.json();
    if (body.action === "delete") {
      const photoId = String(body.photo_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(photoId)) return json(req, { error: "Invalid photo." }, 400);
      const { data: photo, error: photoError } = await userClient.from("property_photos")
        .select("id,storage_path").eq("id", photoId).maybeSingle();
      if (photoError || !photo) return json(req, { error: "Photo not found." }, 404);
      const { error: removeError } = await userClient.storage.from(bucket).remove([photo.storage_path]);
      if (removeError) return json(req, { error: "The image could not be removed from storage." }, 500);
      const { error: deleteError } = await userClient.from("property_photos").delete().eq("id", photoId);
      if (deleteError) return json(req, { error: "The image file was removed, but its photo record needs administrator attention." }, 500);
      return json(req, { deleted: true });
    }
    return json(req, { error: "Unsupported photo operation." }, 400);
  } catch (_error) {
    return json(req, { error: "The photo request could not be completed. Please try again." }, 500);
  }
});
