-- Allow the trusted Edge Function service role to create and clean up staff membership rows.
-- Browser roles are not granted additional write access.
begin;

grant usage on schema public to service_role;
grant select, insert, update, delete on table public.prime_staff to service_role;

commit;
