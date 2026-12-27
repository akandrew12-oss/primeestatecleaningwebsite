-- PRIME staff roles and simple customer assignment.
-- Run once in Supabase SQL Editor after the existing migrations 001-009.

begin;

-- Preserve existing editor accounts as website administrators.
update public.prime_staff set role = 'website_admin' where role = 'editor';

alter table public.prime_staff
  drop constraint if exists prime_staff_role_check;

alter table public.prime_staff
  add constraint prime_staff_role_check
  check (role in ('owner','website_admin','property_agent','cleaning_team'));

alter table public.prime_staff
  add column if not exists display_name text;

alter table public.enquiries
  add column if not exists assigned_to uuid references public.prime_staff(user_id) on delete set null,
  add column if not exists assigned_team text
    check (assigned_team is null or assigned_team in ('property','cleaning'));

create index if not exists enquiries_assigned_to_created_idx
  on public.enquiries (assigned_to, created_at desc);

create or replace function public.is_prime_content_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.prime_staff s
    where s.user_id = (select auth.uid())
      and s.active = true
      and s.role in ('owner','website_admin')
  );
$$;

create or replace function public.guard_prime_enquiry_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assignee_role text;
begin
  if tg_op = 'UPDATE' and not public.is_prime_content_admin() then
    if (to_jsonb(new) - 'status' - 'updated_at')
       is distinct from
       (to_jsonb(old) - 'status' - 'updated_at') then
      raise exception 'Assigned team members may only update enquiry status.';
    end if;
  end if;

  if new.assigned_to is null then
    if new.assigned_team is not null then
      raise exception 'Choose a team member before setting an assigned team.';
    end if;
    return new;
  end if;

  select s.role into assignee_role
  from public.prime_staff s
  where s.user_id = new.assigned_to and s.active = true;

  if assignee_role is null then
    raise exception 'The selected team member is not active.';
  end if;

  if new.assigned_team = 'property' and assignee_role <> 'property_agent' then
    raise exception 'Assign property enquiries to an active property agent.';
  elsif new.assigned_team = 'cleaning' and assignee_role <> 'cleaning_team' then
    raise exception 'Assign cleaning enquiries to an active cleaning team member.';
  elsif new.assigned_team is null then
    raise exception 'Select the team before assigning a customer.';
  end if;

  return new;
end;
$$;

drop trigger if exists prime_enquiry_assignment_guard on public.enquiries;
create trigger prime_enquiry_assignment_guard
before insert or update on public.enquiries
for each row execute function public.guard_prime_enquiry_assignment();

-- Property listings and photo management belong to the owner and website administrator.
drop policy if exists "staff manages properties" on public.properties;
drop policy if exists "content admins manage properties" on public.properties;
create policy "content admins manage properties" on public.properties
  for all to authenticated
  using (public.is_prime_content_admin())
  with check (public.is_prime_content_admin());

drop policy if exists "staff manages photos" on public.property_photos;
drop policy if exists "content admins manage photos" on public.property_photos;
create policy "content admins manage photos" on public.property_photos
  for all to authenticated
  using (public.is_prime_content_admin())
  with check (public.is_prime_content_admin());

-- The owner/website administrator can see and assign all enquiries.
-- Team members can see only enquiries assigned to their own account.
drop policy if exists "staff reads enquiries" on public.enquiries;
drop policy if exists "staff updates enquiries" on public.enquiries;
drop policy if exists "content admins read all enquiries" on public.enquiries;
create policy "content admins read all enquiries" on public.enquiries
  for select to authenticated using (public.is_prime_content_admin());
drop policy if exists "assigned team reads own enquiries" on public.enquiries;
create policy "assigned team reads own enquiries" on public.enquiries
  for select to authenticated using (assigned_to = (select auth.uid()));
drop policy if exists "content admins update all enquiries" on public.enquiries;
create policy "content admins update all enquiries" on public.enquiries
  for update to authenticated
  using (public.is_prime_content_admin())
  with check (public.is_prime_content_admin());
drop policy if exists "assigned team updates own enquiry status" on public.enquiries;
create policy "assigned team updates own enquiry status" on public.enquiries
  for update to authenticated
  using (assigned_to = (select auth.uid()))
  with check (assigned_to = (select auth.uid()));

-- Property agents may manage only viewing records they personally recorded.
drop policy if exists "staff manages property viewings" on public.property_viewings;
drop policy if exists "owner admins manage viewings" on public.property_viewings;
create policy "owner admins manage viewings" on public.property_viewings
  for all to authenticated
  using (public.is_prime_content_admin())
  with check (public.is_prime_content_admin());
drop policy if exists "agents manage own viewings" on public.property_viewings;
create policy "agents manage own viewings" on public.property_viewings
  for all to authenticated
  using (
    recorded_by = (select auth.uid())
    and exists (select 1 from public.prime_staff s
      where s.user_id = (select auth.uid()) and s.active and s.role = 'property_agent')
  )
  with check (
    recorded_by = (select auth.uid())
    and exists (select 1 from public.prime_staff s
      where s.user_id = (select auth.uid()) and s.active and s.role = 'property_agent')
  );

-- Financial deal records remain owner-only.
drop policy if exists "staff manages property deals" on public.property_deals;
drop policy if exists "owner manages property deals" on public.property_deals;
create policy "owner manages property deals" on public.property_deals
  for all to authenticated
  using (public.is_prime_owner())
  with check (public.is_prime_owner());

-- Restrict direct photo storage writes to content administrators too.
drop policy if exists "staff uploads property photo objects" on storage.objects;
drop policy if exists "staff updates property photo objects" on storage.objects;
drop policy if exists "staff deletes property photo objects" on storage.objects;
drop policy if exists "content admins upload property photo objects" on storage.objects;
create policy "content admins upload property photo objects" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'prime-property-photos' and public.is_prime_content_admin()
  );
drop policy if exists "content admins update property photo objects" on storage.objects;
create policy "content admins update property photo objects" on storage.objects
  for update to authenticated using (
    bucket_id = 'prime-property-photos' and public.is_prime_content_admin()
  ) with check (
    bucket_id = 'prime-property-photos' and public.is_prime_content_admin()
  );
drop policy if exists "content admins delete property photo objects" on storage.objects;
create policy "content admins delete property photo objects" on storage.objects
  for delete to authenticated using (
    bucket_id = 'prime-property-photos' and public.is_prime_content_admin()
  );

commit;

comment on column public.enquiries.assigned_to is
  'Active PRIME staff account responsible for following up this customer.';
comment on column public.enquiries.assigned_team is
  'Customer service team: property or cleaning.';
