-- Restrict public enquiry submissions to customer-provided website enquiries.
-- Public visitors must not be able to set internal workflow fields such as status,
-- staff assignment or WhatsApp provider identifiers.
-- Apply after migrations 001-013.

begin;

drop policy if exists "public submits enquiries" on public.enquiries;
drop policy if exists "public submits website enquiries" on public.enquiries;
create policy "public submits website enquiries" on public.enquiries
  for insert to anon
  with check (
    source = 'website'
    and status = 'new'
    and assigned_to is null
    and assigned_team is null
    and external_message_id is null
    and char_length(customer_name) between 2 and 100
    and char_length(phone) between 7 and 30
    and char_length(message) between 5 and 3000
    and (property_id is null or exists (
      select 1
      from public.properties p
      where p.id = property_id and p.status = 'published'
    ))
  );

-- The dashboard's manual WhatsApp-entry form is available only to Owner
-- and Website Admin. It creates a new, unassigned WhatsApp enquiry.
drop policy if exists "content admins insert enquiries" on public.enquiries;
create policy "content admins insert enquiries" on public.enquiries
  for insert to authenticated
  with check (
    public.is_prime_content_admin()
    and source = 'whatsapp'
    and status = 'new'
    and assigned_to is null
    and assigned_team is null
    and external_message_id is null
    and char_length(customer_name) between 2 and 100
    and char_length(phone) between 7 and 30
    and char_length(message) between 5 and 3000
    and (property_id is null or exists (
      select 1
      from public.properties p
      where p.id = property_id and p.status = 'published'
    ))
  );

commit;
