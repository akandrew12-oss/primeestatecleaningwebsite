-- First-party, privacy-minimised website analytics for PRIME.
create table if not exists public.prime_website_page_views (
  id bigint generated always as identity primary key,
  visitor_id uuid not null,
  session_id uuid not null,
  page_path text not null,
  referrer_host text,
  viewed_at timestamptz not null default now()
);

create index if not exists prime_website_page_views_viewed_at_idx
  on public.prime_website_page_views (viewed_at desc);
create index if not exists prime_website_page_views_visitor_idx
  on public.prime_website_page_views (visitor_id);

alter table public.prime_website_page_views enable row level security;
revoke all on public.prime_website_page_views from anon, authenticated;

create or replace function public.record_prime_website_view(
  p_visitor_id uuid,
  p_session_id uuid,
  p_page_path text,
  p_referrer_host text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_visitor_id is null or p_session_id is null then
    raise exception 'Visitor and session identifiers are required';
  end if;
  if p_page_path is null or length(p_page_path) > 300 then
    raise exception 'Invalid page path';
  end if;
  insert into public.prime_website_page_views
    (visitor_id, session_id, page_path, referrer_host)
  select p_visitor_id, p_session_id, p_page_path,
         case when p_referrer_host is null then null else left(p_referrer_host, 180) end
  where not exists (
    select 1 from public.prime_website_page_views v
    where v.visitor_id = p_visitor_id
      and v.session_id = p_session_id
      and v.page_path = p_page_path
      and v.viewed_at > now() - interval '30 minutes'
  );
end;
$$;

revoke all on function public.record_prime_website_view(uuid, uuid, text, text) from public;
grant execute on function public.record_prime_website_view(uuid, uuid, text, text) to anon, authenticated;

create or replace function public.get_prime_website_analytics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not exists (
    select 1 from public.prime_staff s
    where s.user_id = auth.uid()
      and s.active = true
      and s.role = 'owner'
  ) then
    raise exception 'Owner access required';
  end if;

  select jsonb_build_object(
    'total_views', (select count(*) from public.prime_website_page_views),
    'unique_visitors', (select count(distinct visitor_id) from public.prime_website_page_views),
    'views_30_days', (select count(*) from public.prime_website_page_views where viewed_at >= now() - interval '30 days'),
    'visitors_30_days', (select count(distinct visitor_id) from public.prime_website_page_views where viewed_at >= now() - interval '30 days'),
    'top_pages', coalesce((
      select jsonb_agg(jsonb_build_object('page_path', page_path, 'views', views) order by views desc)
      from (
        select page_path, count(*) as views
        from public.prime_website_page_views
        where viewed_at >= now() - interval '30 days'
        group by page_path
        order by views desc
        limit 8
      ) pages
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', day::date, 'views', views, 'visitors', visitors) order by day)
      from (
        select d.day,
          (select count(*) from public.prime_website_page_views v where v.viewed_at >= d.day and v.viewed_at < d.day + interval '1 day') as views,
          (select count(distinct visitor_id) from public.prime_website_page_views v where v.viewed_at >= d.day and v.viewed_at < d.day + interval '1 day') as visitors
        from generate_series(current_date - interval '29 days', current_date, interval '1 day') d(day)
      ) trend
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_prime_website_analytics() from public, anon;
grant execute on function public.get_prime_website_analytics() to authenticated;
