-- PRIME staff directory read access for owner and website administrators.
-- Website administrators need to see active property and cleaning team members
-- in order to assign customer enquiries. Only the owner can add or edit staff.

begin;
drop policy if exists "content admins read staff directory" on public.prime_staff;
create policy "content admins read staff directory" on public.prime_staff
  for select to authenticated
  using (public.is_prime_content_admin());
commit;
