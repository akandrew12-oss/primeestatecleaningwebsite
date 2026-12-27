-- PRIME unified enquiry inbox: label website and WhatsApp submissions.
alter table public.enquiries
  add column if not exists source text not null default 'website'
  check (source in ('website', 'whatsapp'));

alter table public.enquiries
  add column if not exists external_message_id text;

create unique index if not exists enquiries_external_message_id_unique
  on public.enquiries (external_message_id)
  where external_message_id is not null;

create index if not exists enquiries_source_created_idx
  on public.enquiries (source, created_at desc);

comment on column public.enquiries.source is
  'Origin of the customer enquiry: website form or WhatsApp Business webhook.';
comment on column public.enquiries.external_message_id is
  'Provider message identifier used to prevent duplicate WhatsApp webhook deliveries.';
