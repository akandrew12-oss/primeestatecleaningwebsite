-- PRIME property viewing register. Each client visit is an independent record.
create table if not exists public.property_viewings (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  client_name text not null check (char_length(client_name) between 2 and 100),
  phone text not null check (char_length(phone) between 7 and 30),
  viewing_at timestamptz not null,
  attendees_count integer not null default 1 check (attendees_count between 1 and 50),
  interest_level text not null default 'considering'
    check (interest_level in ('interested','considering','not_interested')),
  feedback text check (feedback is null or char_length(feedback) <= 1000),
  follow_up_date date,
  outcome text not null default 'pending'
    check (outcome in ('pending','offer_made','negotiating','successful','lost')),
  notes text check (notes is null or char_length(notes) <= 2000),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists property_viewings_property_date_idx
  on public.property_viewings (property_id, viewing_at desc);
create index if not exists property_viewings_created_idx
  on public.property_viewings (created_at desc);

alter table public.property_viewings enable row level security;

drop policy if exists "staff manages property viewings" on public.property_viewings;
create policy "staff manages property viewings" on public.property_viewings
  for all to authenticated
  using (public.is_prime_staff())
  with check (public.is_prime_staff());

grant select, insert, update on table public.property_viewings to authenticated;

comment on table public.property_viewings is
  'Private staff register. One row per client viewing; linked to the property viewed.';
