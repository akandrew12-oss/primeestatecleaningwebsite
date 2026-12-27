-- Allow visitors to submit enquiries; RLS continues to block public reads and updates.
grant insert on table public.enquiries to anon, authenticated;
-- Staff dashboard access is still constrained by the staff RLS policies.
grant select, update on table public.enquiries to authenticated;
