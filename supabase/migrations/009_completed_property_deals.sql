-- PRIME completed property deals. These are actual completed transactions, not enquiries or estimates.
create table if not exists public.property_deals (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  enquiry_id uuid references public.enquiries(id) on delete set null,
  transaction_type text not null check (transaction_type in ('sale','rent')),
  customer_name text not null check (char_length(customer_name) between 2 and 100),
  phone text check (phone is null or char_length(phone) <= 30),
  deal_amount numeric(14,2) not null check (deal_amount > 0),
  currency text not null default 'ZMW' check (currency in ('ZMW','USD')),
  commission_received numeric(14,2) check (commission_received is null or commission_received >= 0),
  completed_on date not null default current_date,
  notes text check (notes is null or char_length(notes) <= 2000),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists property_deals_completed_idx
  on public.property_deals (completed_on desc);
create index if not exists property_deals_property_idx
  on public.property_deals (property_id, completed_on desc);
create index if not exists property_deals_enquiry_idx
  on public.property_deals (enquiry_id)
  where enquiry_id is not null;

alter table public.property_deals enable row level security;

drop policy if exists "staff manages property deals" on public.property_deals;
create policy "staff manages property deals" on public.property_deals
  for all to authenticated
  using (public.is_prime_staff())
  with check (public.is_prime_staff());

grant select, insert, update, delete on table public.property_deals to authenticated;

comment on table public.property_deals is
  'Private register of completed property sales and rentals. Amounts are actual recorded deal values; commission_received records only fees actually received by PRIME.';
