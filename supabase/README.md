# Supabase backend setup for PRIME

This repository contains a starter migration at `supabase/migrations/001_prime_backend.sql`.

## Before applying
1. Create a Supabase project owned by PRIME/the business owner.
2. Enable email/password authentication, require MFA for staff, and disable public sign-ups.
3. Open the Supabase SQL Editor and run the migration file.
4. Create the first owner account through Supabase Auth.
5. In the SQL Editor, add that account's UUID to `prime_staff` as the first owner:

```sql
insert into public.prime_staff (user_id, role)
values ('REPLACE-WITH-AUTH-USER-UUID', 'owner');
```

6. Verify that an unauthenticated visitor cannot read enquiries, create/update properties, or upload/delete photos.
7. Configure an Edge Function or trusted server endpoint for photo uploads and enquiry rate limiting. Enforce the 10-photo limit server-side.
8. Keep the Supabase service-role key private. Only the project URL and anon/publishable key may be used by a browser client, and only with these database/storage policies enabled.

## Important
The migration is a starting point, not a production launch. It has not been applied to a live project because no PRIME-owned Supabase project has been connected or authorised in this workspace. Do not add credentials to GitHub. Backups, CAPTCHA/rate limits, image processing/scanning, MFA enforcement and end-to-end security tests remain launch requirements.
