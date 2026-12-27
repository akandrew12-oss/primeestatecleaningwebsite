# PRIME WhatsApp Business inbox setup

The owner dashboard can display website enquiries and incoming WhatsApp Cloud API messages in one list.

## 1. Apply the database migration

Run the SQL in `supabase/migrations/005_unified_enquiry_inbox.sql` in the Supabase SQL Editor before enabling the new dashboard or webhook. It adds the `source` label and a provider message ID used to prevent duplicate webhook deliveries.

## 2. Deploy the webhook

Open the repository's Actions tab and run **Deploy PRIME photo upload function** using the `main` branch. The workflow deploys both the existing photo function and `whatsapp-webhook`.

Webhook callback URL:

`https://dtsptsaqetbzpscjhzki.supabase.co/functions/v1/whatsapp-webhook`

The webhook accepts Meta's GET verification request and signed POST event deliveries. It checks `X-Hub-Signature-256` using the Meta app secret before saving inbound messages.

## 3. Add server-side secrets in Supabase

In Supabase Dashboard, open Project Settings / Edge Functions / Secrets (the exact menu label may vary) and add:

- `META_APP_SECRET`: App Secret from the Meta developer app.
- `WHATSAPP_VERIFY_TOKEN`: A long, randomly generated private string that you also enter in Meta's webhook setup.

Do not put either value in website files, GitHub commits, or chat messages. The Supabase Edge Functions runtime supplies the project URL and service-role key to functions; the webhook reads them only on the server.

## 4. Configure Meta WhatsApp Cloud API

You need a Meta developer app with the WhatsApp product, a WhatsApp Business Account, and a phone number registered for the WhatsApp Business Platform. A normal WhatsApp click-to-chat link alone does not provide incoming-message webhooks.

In the Meta app's WhatsApp webhook configuration:

- Set the callback URL above.
- Enter the exact same private verify token stored as `WHATSAPP_VERIFY_TOKEN`.
- Complete Meta's verification.
- Subscribe the WhatsApp Business Account to the `messages` webhook field.

After a customer sends a message to the connected business number, the webhook saves the sender, phone number, message, timestamp, and source `whatsapp` in the PRIME enquiries table. The owner dashboard labels website and WhatsApp entries separately.

## Notes

- Existing click-to-chat links continue to work, but messages sent through a normal WhatsApp app will not appear in the dashboard until the business number is connected to the WhatsApp Business Platform and subscribed to the webhook.
- The webhook stores incoming message text and basic attachment placeholders. It does not download media or send replies.
- Meta may require business/app verification and platform policy compliance. WhatsApp Business Platform pricing and account eligibility are controlled by Meta.
