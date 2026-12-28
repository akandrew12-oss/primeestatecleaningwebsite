-- PRIME Estate & Cleaning Services
-- READ-ONLY launch verification. Safe to run in Supabase SQL Editor.
-- This script does not change data, policies, accounts or settings.

-- 1. Confirm all seven expected application tables exist.
select
  expected.table_name,
  case when actual.table_name is null then 'MISSING' else 'PRESENT' end as status
from (values
  ('prime_staff'),
  ('properties'),
  ('property_photos'),
  ('enquiries'),
  ('prime_audit_events'),
  ('property_deals'),
  ('property_viewings')
) as expected(table_name)
left join information_schema.tables actual
  on actual.table_schema = 'public'
 and actual.table_name = expected.table_name
order by expected.table_name;

-- 2. Confirm row-level security is enabled on every expected table.
select
  expected.tablename,
  coalesce(actual.rowsecurity, false) as rls_enabled,
  case when actual.tablename is null then 'MISSING'
       when actual.rowsecurity then 'ENABLED'
       else 'NOT ENABLED' end as status
from (values
  ('prime_staff'),
  ('properties'),
  ('property_photos'),
  ('enquiries'),
  ('prime_audit_events'),
  ('property_deals'),
  ('property_viewings')
) as expected(tablename)
left join pg_tables actual
  on actual.schemaname = 'public'
 and actual.tablename = expected.tablename
order by expected.tablename;

-- 3. Confirm the PRIME property-photo bucket configuration.
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
from storage.buckets
where id = 'prime-property-photos';

-- 4. Review application and storage policies. Inspect policy roles and
-- commands; this is a review report, not an automatic security certification.
select
  schemaname,
  tablename,
  policyname,
  roles,
  cmd
from pg_policies
where schemaname in ('public', 'storage')
  and (
    tablename in (
      'prime_staff',
      'properties',
      'property_photos',
      'enquiries',
      'prime_audit_events',
      'property_deals',
      'property_viewings'
    )
    or (schemaname = 'storage' and tablename = 'objects')
  )
order by schemaname, tablename, policyname;

-- 5. Show staff access status and role assignments for Owner review.
-- This query returns staff names/roles/status; do not share its output publicly.
select
  display_name,
  role,
  active,
  created_at
from public.prime_staff
order by role, display_name;
