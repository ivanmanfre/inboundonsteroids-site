-- 2026-12-01 Ivan: "where from google" -> Search Console queries for inboundonsteroids.com, pulled daily by the
-- gsc-sync edge function (service account ios-search-reader, Ivan's GCP project dazzling-lodge-516412-c6).
-- Undo: remove function public.operator_site_search(int) and table public.site_search_queries.
create table if not exists public.site_search_queries (
  day date not null,
  query text not null,
  page text not null,
  clicks int not null default 0,
  impressions int not null default 0,
  position numeric not null default 0,
  synced_at timestamptz not null default now(),
  primary key (day, query, page)
);
alter table public.site_search_queries enable row level security;

create or replace function public.operator_site_search(p_days int default 28)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_temp' as $$
declare v_days int := greatest(1, least(coalesce(p_days, 28), 480));
        v_last date;
begin
  perform public.anna_assert_operator();
  select max(day) into v_last from public.site_search_queries;
  return (
    with w as (select * from public.site_search_queries where v_last is not null and day > v_last - v_days)
    select jsonb_build_object(
      'last_day', v_last, 'days', v_days,
      'clicks', (select coalesce(sum(clicks), 0) from w),
      'impressions', (select coalesce(sum(impressions), 0) from w),
      'queries', coalesce((select jsonb_agg(q order by (q->>'impressions')::int desc) from (
          select jsonb_build_object('query', query, 'clicks', sum(clicks), 'impressions', sum(impressions),
                 'position', round(sum(position * impressions) / nullif(sum(impressions), 0), 1),
                 'page', (array_agg(page order by impressions desc))[1]) q
          from w group by query order by sum(impressions) desc limit 25) t), '[]'::jsonb),
      'pages', coalesce((select jsonb_agg(p order by (p->>'impressions')::int desc) from (
          select jsonb_build_object('page', page, 'clicks', sum(clicks), 'impressions', sum(impressions)) p
          from w group by page order by sum(impressions) desc limit 15) t), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.operator_site_search(int) from public, anon;
grant execute on function public.operator_site_search(int) to authenticated, service_role;
