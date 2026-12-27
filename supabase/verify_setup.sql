-- PRIME Estate & Cleaning Services
-- READ-ONLY verification checks. Safe to run after migration 001.
-- This script does not change data or create accounts.

-- 1. Confirm all expected public tables exist.
select
  expected.table_name,
  case when actual.table_name is null then 'MISSING' else 'PRESENT' end as status
from (values
  ('prime_staff'),
  ('properties'),
  ('property_photos'),
  ('enquiries'),
  ('prime_audit_events')
) as expected(table_name)
left join information_schema.tables actual
  on actual.table_schema = 'public'
 and actual.table_name = expected.table_name
order by expected.table_name;

-- 2. Confirm the property photo storage bucket exists.
select
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
from storage.buckets
where id = 'prime-property-photos';

-- 3. Review row-level security status for the expected tables.
select
  schemaname,
  tablename,
  rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'prime_staff',
    'properties',
    'property_photos',
    'enquiries',
    'prime_audit_events'
  )
order by tablename;

-- 4. Review policies installed by migration 001.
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
      'prime_audit_events'
    )
    or (schemaname = 'storage' and tablename = 'objects'
        and policyname ilike '%property photo%')
  )
order by schemaname, tablename, policyname;
