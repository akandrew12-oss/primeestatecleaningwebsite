-- PRIME property photo safeguards.
-- The parent-row lock serializes concurrent metadata inserts per property.
create or replace function public.enforce_prime_property_photo_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  photo_count integer;
begin
  perform 1 from public.properties
   where id = new.property_id
   for update;

  if not found then
    raise exception 'Property not found';
  end if;

  select count(*) into photo_count
    from public.property_photos
   where property_id = new.property_id
     and (tg_op <> 'UPDATE' or id <> new.id);

  if photo_count >= 10 then
    raise exception 'A property can have no more than 10 photos';
  end if;

  if tg_op = 'INSERT' then
    select coalesce(max(display_order), -1) + 1 into new.display_order
      from public.property_photos
     where property_id = new.property_id;
  elsif new.display_order is null or new.display_order < 0 or new.display_order > 9 then
    raise exception 'Invalid photo display order';
  end if;

  return new;
end;
$$;

drop trigger if exists prime_property_photo_limit on public.property_photos;
create trigger prime_property_photo_limit
before insert or update of property_id, display_order
on public.property_photos
for each row execute function public.enforce_prime_property_photo_limit();

grant select on table public.property_photos to authenticated;
