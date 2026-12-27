-- PRIME Estate & Cleaning Services
-- Supabase/PostgreSQL starter schema. Apply only after creating the business-owned Supabase project.
-- This migration does NOT create an owner account. Add the first staff row manually
-- from the Supabase SQL editor after creating the owner's Auth user.

create extension if not exists pgcrypto;

create table if not exists public.prime_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 5 and 140),
  transaction text not null check (transaction in ('sale', 'rent')),
  property_type text not null check (char_length(property_type) between 2 and 60),
  location text not null check (char_length(location) between 2 and 160),
  price_label text not null default 'Price on enquiry' check (char_length(price_label) <= 80),
  price_amount numeric(14,2) check (price_amount is null or price_amount >= 0),
  size_value numeric(14,2) check (size_value is null or size_value > 0),
  size_unit text check (size_unit is null or size_unit in ('m²', 'acres', 'hectares')),
  description text not null default '' check (char_length(description) <= 5000),
  status text not null default 'draft'
    check (status in ('draft', 'published', 'under_offer', 'sold', 'rented', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);

create table if not exists public.property_photos (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  storage_path text not null unique check (storage_path !~ '(^/|\.\.|\\)'),
  alt_text text not null default '' check (char_length(alt_text) <= 180),
  display_order smallint not null default 0 check (display_order between 0 and 9),
  created_at timestamptz not null default now(),
  unique (property_id, display_order)
);

create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  phone text not null check (char_length(phone) between 7 and 30),
  email text check (email is null or char_length(email) <= 254),
  message text not null check (char_length(message) between 5 and 3000),
  status text not null default 'new' check (status in ('new', 'contacted', 'viewing', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.prime_audit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (char_length(event_type) <= 80),
  record_type text not null check (char_length(record_type) <= 60),
  record_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists properties_public_idx
  on public.properties (status, transaction, created_at desc);
create index if not exists enquiries_created_idx
  on public.enquiries (created_at desc);
create index if not exists enquiries_status_idx
  on public.enquiries (status, created_at desc);
create index if not exists property_photos_order_idx
  on public.property_photos (property_id, display_order);

create or replace function public.is_prime_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.prime_staff s
    where s.user_id = (select auth.uid()) and s.active = true
  );
$$;

create or replace function public.is_prime_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.prime_staff s
    where s.user_id = (select auth.uid())
      and s.active = true and s.role = 'owner'
  );
$$;

alter table public.prime_staff enable row level security;
alter table public.properties enable row level security;
alter table public.property_photos enable row level security;
alter table public.enquiries enable row level security;
alter table public.prime_audit_events enable row level security;

-- Staff can inspect their own membership; only an existing owner can manage staff.
drop policy if exists "staff read own membership" on public.prime_staff;
create policy "staff read own membership" on public.prime_staff
  for select to authenticated using (user_id = (select auth.uid()) or public.is_prime_owner());
drop policy if exists "owner manages staff" on public.prime_staff;
create policy "owner manages staff" on public.prime_staff
  for all to authenticated using (public.is_prime_owner()) with check (public.is_prime_owner());

-- Published listings and their photos are public; all listing changes require staff.
drop policy if exists "public reads published properties" on public.properties;
create policy "public reads published properties" on public.properties
  for select to anon, authenticated using (status = 'published' or public.is_prime_staff());
drop policy if exists "staff manages properties" on public.properties;
create policy "staff manages properties" on public.properties
  for all to authenticated using (public.is_prime_staff()) with check (public.is_prime_staff());

drop policy if exists "public reads published photos" on public.property_photos;
create policy "public reads published photos" on public.property_photos
  for select to anon, authenticated using (
    exists (
      select 1 from public.properties p
      where p.id = property_id and (p.status = 'published' or public.is_prime_staff())
    )
  );
drop policy if exists "staff manages photos" on public.property_photos;
create policy "staff manages photos" on public.property_photos
  for all to authenticated using (public.is_prime_staff()) with check (public.is_prime_staff());

-- Public visitors may submit an enquiry, but cannot read or update customer records.
drop policy if exists "public submits enquiries" on public.enquiries;
create policy "public submits enquiries" on public.enquiries
  for insert to anon, authenticated with check (
    char_length(customer_name) between 2 and 100
    and char_length(phone) between 7 and 30
    and char_length(message) between 5 and 3000
    and (property_id is null or exists (
      select 1 from public.properties p where p.id = property_id and p.status = 'published'
    ))
  );
drop policy if exists "staff reads enquiries" on public.enquiries;
create policy "staff reads enquiries" on public.enquiries
  for select to authenticated using (public.is_prime_staff());
drop policy if exists "staff updates enquiries" on public.enquiries;
create policy "staff updates enquiries" on public.enquiries
  for update to authenticated using (public.is_prime_staff()) with check (public.is_prime_staff());

drop policy if exists "staff reads audit events" on public.prime_audit_events;
create policy "staff reads audit events" on public.prime_audit_events
  for select to authenticated using (public.is_prime_staff());
drop policy if exists "staff writes audit events" on public.prime_audit_events;
create policy "staff writes audit events" on public.prime_audit_events
  for insert to authenticated with check (
    public.is_prime_staff() and actor_user_id = (select auth.uid())
  );

-- Public image bucket. Objects are public-read only; writes are staff-only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prime-property-photos', 'prime-property-photos', true, 8388608,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public reads property photo objects" on storage.objects;
create policy "public reads property photo objects" on storage.objects
  for select to anon, authenticated using (bucket_id = 'prime-property-photos');
drop policy if exists "staff uploads property photo objects" on storage.objects;
create policy "staff uploads property photo objects" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'prime-property-photos' and public.is_prime_staff()
  );
drop policy if exists "staff updates property photo objects" on storage.objects;
create policy "staff updates property photo objects" on storage.objects
  for update to authenticated using (
    bucket_id = 'prime-property-photos' and public.is_prime_staff()
  ) with check (
    bucket_id = 'prime-property-photos' and public.is_prime_staff()
  );
drop policy if exists "staff deletes property photo objects" on storage.objects;
create policy "staff deletes property photo objects" on storage.objects
  for delete to authenticated using (
    bucket_id = 'prime-property-photos' and public.is_prime_staff()
  );

-- IMPORTANT: Enforce the 10-photo cap in a trusted server-side upload operation
-- (transaction/Edge Function), not solely in the browser. Configure auth MFA,
-- disable public sign-up, add CAPTCHA/rate limiting to enquiry submission, and
-- add scheduled backups before production use.
