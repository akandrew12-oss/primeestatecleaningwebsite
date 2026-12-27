-- PRIME public listing read permissions.
-- RLS policies still restrict rows to published properties and their photos.
grant select on table public.properties to anon;
grant select on table public.property_photos to anon;
