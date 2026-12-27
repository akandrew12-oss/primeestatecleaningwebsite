# Supabase backend setup for PRIME

This repository contains the initial database migration and a read-only verification script:

- `supabase/migrations/001_prime_backend.sql` — creates staff, properties, property photos, enquiries, audit events, security policies and the public property-photo bucket.
- `supabase/migrations/002_property_photo_safeguards.sql` — serializes photo inserts per property, enforces the ten-photo maximum in PostgreSQL, and grants staff photo-metadata read access.\n- `supabase/functions/manage-property-photos/index.ts` — authenticated Edge Function for photo uploads and removal; validates image MIME type, file signature, size, staff membership and photo count.\n- `supabase/verify_setup.sql` — checks that the expected tables, bucket and row-level security policies exist. It does not change data.

## Current setup status

The PRIME Supabase project has been created by the business owner. The migration was submitted in the Supabase SQL Editor, but its complete execution has not yet been independently verified. Do not assume the backend is ready until the verification script confirms all expected objects are present.

## Setup sequence

1. In the PRIME Supabase project, open **SQL Editor** and run `supabase/migrations/001_prime_backend.sql`.
2. Run `supabase/verify_setup.sql`. Confirm all five public tables show `PRESENT`, the `prime-property-photos` bucket is returned, and row-level security is enabled for every expected table.
3. Enable email/password authentication, require MFA for staff, and disable public sign-ups.
4. Create the first owner account through Supabase Auth.
5. In the SQL Editor, add that account's UUID to `prime_staff` as the first owner:

```sql
insert into public.prime_staff (user_id, role)
values ('REPLACE-WITH-AUTH-USER-UUID', 'owner');
```

6. Verify that an unauthenticated visitor cannot read enquiries, create/update properties, or upload/delete photos.
7. Run `supabase/migrations/002_property_photo_safeguards.sql` in the SQL Editor.\n8. Deploy the `manage-property-photos` Edge Function from `supabase/functions/manage-property-photos/index.ts`. Set its `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` secrets in the Supabase Edge Function secrets settings. Keep the service-role key only in Supabase secrets; never put it in website files or chat. Leave JWT verification enabled.\n9. Test uploads using JPG, PNG and WebP files, an invalid file, a file larger than 8 MB, and an attempt to exceed ten photos. The database trigger also enforces the ten-photo cap.
10. Keep the Supabase service-role key private. Only the project URL and anon/publishable key may be used by a browser client, and only with these database/storage policies enabled.

## Important

The migration is a starting point, not a production launch. Do not add credentials to GitHub or send passwords/service-role keys in chat. Backups, CAPTCHA/rate limits, image processing/scanning, MFA enforcement and end-to-end security tests remain launch requirements.
