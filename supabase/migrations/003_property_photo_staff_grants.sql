-- Grant the authenticated staff session the table privileges required by the
-- photo Edge Function. Row-level security still restricts access to active staff.
grant select, insert, update, delete on table public.property_photos to authenticated;
