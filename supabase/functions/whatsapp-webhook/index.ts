import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

async function validMetaSignature(rawBody: string, signature: string, appSecret: string): Promise<boolean> {
  if (!signature.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  return safeEqual("sha256=" + toHex(digest), signature);
}

function extractText(message: any): string {
  if (message?.text?.body) return String(message.text.body);
  if (message?.button?.text) return String(message.button.text);
  if (message?.interactive?.button_reply?.title) return String(message.interactive.button_reply.title);
  if (message?.interactive?.list_reply?.title) return String(message.interactive.list_reply.title);
  if (message?.image) return "[Image received]";
  if (message?.document) return "[Document received]";
  if (message?.audio) return "[Audio message received]";
  if (message?.video) return "[Video received]";
  if (message?.location) return "[Location received]";
  return "[WhatsApp message received]";
}

Deno.serve(async (req) => {
  const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN") || "";
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode") || "";
    const token = url.searchParams.get("hub.verify_token") || "";
    const challenge = url.searchParams.get("hub.challenge") || "";
    if (mode === "subscribe" && verifyToken && safeEqual(token, verifyToken) && challenge) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return new Response("Webhook verification failed.", { status: 403 });
  }

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const appSecret = Deno.env.get("META_APP_SECRET") || "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!verifyToken || !appSecret || !supabaseUrl || !serviceRoleKey) {
      console.error("WhatsApp webhook is missing required server configuration.");
      return json({ error: "Webhook is not configured." }, 500);
    }

    const rawBody = await req.text();
    const signature = req.headers.get("x-hub-signature-256") || "";
    if (!await validMetaSignature(rawBody, signature, appSecret)) {
      return json({ error: "Invalid webhook signature." }, 401);
    }

    const payload = JSON.parse(rawBody);
    if (payload?.object !== "whatsapp_business_account") return json({ received: true });

    const db = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== "messages") continue;
        const value = change.value || {};
        const profiles = new Map<string, string>();
        for (const contact of value.contacts || []) {
          const waId = String(contact.wa_id || "");
          const profileName = String(contact.profile?.name || "");
          if (waId && profileName) profiles.set(waId, profileName.slice(0, 100));
        }

        for (const incoming of value.messages || []) {
          const messageId = String(incoming.id || "");
          const sender = String(incoming.from || "");
          if (!messageId || !sender) continue;

          const row = {
            customer_name: profiles.get(sender) || sender,
            phone: sender.startsWith("+") ? sender : "+" + sender,
            email: null,
            property_id: null,
            message: extractText(incoming).slice(0, 3000),
            status: "new",
            source: "whatsapp",
            external_message_id: messageId,
          };

          const { error } = await db.from("enquiries").insert(row);
          if (error && error.code !== "23505") {
            console.error("Could not save an incoming WhatsApp enquiry:", error.code || "database_error");
            return json({ error: "Could not save the incoming message." }, 500);
          }
        }
      }
    }
    return json({ received: true });
  } catch (_error) {
    console.error("WhatsApp webhook processing failed.");
    return json({ error: "Webhook processing failed." }, 500);
  }
});
