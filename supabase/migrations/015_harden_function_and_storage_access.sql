-- PRIME production security hardening.
-- Keep public property-photo URLs readable while preventing public bucket listings.
-- Restrict direct client execution of trigger-only functions.
-- Preserve authenticated RLS helper execution; is_prime_staff remains callable by anon
-- because public listing/photo policies call it for published-content checks.

begin;

-- Trigger functions are invoked by their table triggers, not as client RPCs.
revoke execute on function public.guard_prime_enquiry_assignment()
  from public, anon, authenticated;

revoke execute on function public.enforce_prime_property_photo_limit()
  from public, anon, authenticated;

-- These helpers are required by authenticated RLS policies, but anonymous
-- callers do not need to invoke them directly. Explicitly grant authenticated
-- execution after revoking PUBLIC so RLS policies continue to evaluate.
revoke execute on function public.is_prime_content_admin()
  from public, anon;
grant execute on function public.is_prime_content_admin()
  to authenticated;

revoke execute on function public.is_prime_owner()
  from public, anon;
grant execute on function public.is_prime_owner()
  to authenticated;

-- is_prime_staff() intentionally retains anon execution because the public
-- published-property and published-photo policies call it.

-- Public buckets permit retrieval by object URL without a broad SELECT policy.
-- Limit Storage API object listing to active content administrators.
drop policy if exists "public reads property photo objects" on storage.objects;
drop policy if exists "content admins list property photo objects" on storage.objects;

create policy "content admins list property photo objects"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'prime-property-photos'
    and public.is_prime_content_admin()
  );

commit;
