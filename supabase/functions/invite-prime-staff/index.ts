import { createClient } from "npm:@supabase/supabase-js@2.49.1";

function corsHeaders(req: Request) {
  const requested = req.headers.get("access-control-request-headers");
  return {
    "Access-Control-Allow-Origin": req.headers.get("origin") || "*",
    "Access-Control-Allow-Headers": requested || "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin, Access-Control-Request-Headers",
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return json(req, { error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return json(req, { error: "Staff invitation service is not configured. Ask the administrator to configure its server secrets." }, 500);
    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json(req, { error: "Sign in as the Owner first." }, 401);

    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user) return json(req, { error: "Your sign-in has expired. Please sign in again." }, 401);
    // The Edge Function client has no persisted browser session. Verify the signed
    // access token with getUser() above, then read its AAL claim directly instead
    // of calling getAuthenticatorAssuranceLevel(), which needs a local session.
    let tokenClaims: Record<string, unknown> = {};
    try {
      const token = authorization.slice("Bearer ".length);
      const payload = token.split(".")[1];
      if (!payload) throw new Error("Missing token payload");
      const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
      tokenClaims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    } catch {
      return json(req, { error: "Your secure sign-in could not be verified. Please sign in again." }, 401);
    }
    if (tokenClaims.aal !== "aal2") return json(req, { error: "Complete your authenticator verification before inviting staff." }, 403);
    const { data: owner, error: ownerError } = await caller.from("prime_staff").select("role,active").eq("user_id", authData.user.id).maybeSingle();
    if (ownerError || !owner?.active || owner.role !== "owner") return json(req, { error: "Only an active PRIME Owner can invite staff." }, 403);

    const body = await req.json();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const role = String(body.role || "");
    if (name.length < 2 || name.length > 100) return json(req, { error: "Enter a staff name between 2 and 100 characters." }, 400);
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(req, { error: "Enter a valid email address." }, 400);
    if (!["website_admin", "property_agent", "cleaning_team"].includes(role)) return json(req, { error: "Choose Website Admin, Property Agent or Cleaning Team." }, 400);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const redirectTo = "https://akandrew12-oss.github.io/primeestatecleaningwebsite./admin/";

    // If an earlier invitation already created this auth account and staff row,
    // resend a password-setup link instead of trying to create a duplicate user.
    const { data: usersPage, error: usersError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (usersError) {
      console.error("PRIME staff account lookup failed:", usersError.message);
      return json(req, { error: "The existing staff account could not be checked. Please try again." }, 500);
    }
    const existingUser = usersPage.users.find(user => user.email?.toLowerCase() === email);
    if (existingUser) {
      const { data: existingStaff, error: staffError } = await admin.from("prime_staff")
        .select("user_id,role,active").eq("user_id", existingUser.id).maybeSingle();
      if (staffError) {
        console.error("PRIME existing staff lookup failed:", staffError.message);
        return json(req, { error: "The existing staff membership could not be checked. Please try again." }, 500);
      }
      if (!existingStaff || !existingStaff.active || existingStaff.role !== role) {
        return json(req, { error: "This email already has an account. Ask the Owner to check its existing staff access before sending another invitation." }, 409);
      }
      const { error: resendError } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
      if (resendError) {
        console.error("PRIME staff setup email resend failed:", resendError.message);
        return json(req, { error: "The staff account exists, but its password-setup email could not be resent. Please try again." }, 400);
      }
      return json(req, { invited: true, resent: true, role });
    }

    const { data: invitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { data: { display_name: name }, redirectTo });
    if (inviteError || !invitation.user) {
      console.error("PRIME staff invitation failed:", inviteError?.message);
      return json(req, { error: "The invitation could not be sent. Check the email address and try again." }, 400);
    }
    const { error: insertError } = await admin.from("prime_staff").insert({ user_id: invitation.user.id, role, display_name: name, active: true });
    if (insertError) {
      await admin.auth.admin.deleteUser(invitation.user.id);
      console.error("PRIME staff membership creation failed:", insertError.message);
      return json(req, { error: "The invitation could not be activated. Please try again or contact the administrator." }, 500);
    }
    return json(req, { invited: true, role });
  } catch (error) {
    console.error("PRIME staff invitation error:", error);
    return json(req, { error: "The staff invitation could not be completed. Please try again." }, 500);
  }
});
