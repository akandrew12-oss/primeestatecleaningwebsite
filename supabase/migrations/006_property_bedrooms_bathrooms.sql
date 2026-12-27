-- Optional bedroom and bathroom counts for residential listings.
alter table public.properties
  add column if not exists bedrooms integer,
  add column if not exists bathrooms integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'properties_bedrooms_range_check') then
    alter table public.properties add constraint properties_bedrooms_range_check
      check (bedrooms is null or bedrooms between 0 and 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'properties_bathrooms_range_check') then
    alter table public.properties add constraint properties_bathrooms_range_check
      check (bathrooms is null or bathrooms between 0 and 100);
  end if;
end $$;
