-- Ensure deactivated PRIME staff cannot read or update assigned enquiries.
-- Apply after migrations 001-012 in the Supabase SQL Editor.

begin;

drop policy if exists "assigned team reads own enquiries" on public.enquiries;
create policy "assigned active team reads own enquiries" on public.enquiries
  for select to authenticated
  using (
    assigned_to = (select auth.uid())
    and exists (
      select 1
      from public.prime_staff s
      where s.user_id = (select auth.uid())
        and s.active = true
        and s.role in ('property_agent','cleaning_team')
    )
  );

drop policy if exists "assigned team updates own enquiry status" on public.enquiries;
create policy "assigned active team updates own enquiry status" on public.enquiries
  for update to authenticated
  using (
    assigned_to = (select auth.uid())
    and exists (
      select 1
      from public.prime_staff s
      where s.user_id = (select auth.uid())
        and s.active = true
        and s.role in ('property_agent','cleaning_team')
    )
  )
  with check (
    assigned_to = (select auth.uid())
    and exists (
      select 1
      from public.prime_staff s
      where s.user_id = (select auth.uid())
        and s.active = true
        and s.role in ('property_agent','cleaning_team')
    )
  );

commit;
