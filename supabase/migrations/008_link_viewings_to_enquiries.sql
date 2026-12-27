-- Link each recorded property viewing to the originating customer enquiry when known.
-- Nullable so walk-ins and historical viewing records remain valid.
alter table public.property_viewings
  add column if not exists enquiry_id uuid
  references public.enquiries(id) on delete set null;

create index if not exists property_viewings_enquiry_idx
  on public.property_viewings (enquiry_id)
  where enquiry_id is not null;

comment on column public.property_viewings.enquiry_id is
  'Optional originating enquiry; null for walk-in clients or unlinked historical records.';
