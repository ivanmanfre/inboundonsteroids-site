-- 2026-12-01 Ivan: "can we know more details like where exactly on chat gpt... where from google".
-- ChatGPT never passes the prompt, so we ask it ourselves: a weekly run of fixed buyer questions against
-- ChatGPT (OpenAI web search) and Gemini (Google Search grounding), stored per question.
-- Undo: remove function public.operator_site_ai_checks() and table public.site_ai_checks.
create table if not exists public.site_ai_checks (
  id bigserial primary key,
  run_id uuid not null,
  run_at timestamptz not null default now(),
  engine text not null check (engine in ('chatgpt','gemini')),
  question text not null,
  mentioned boolean not null default false,   -- the answer names InboundOnSteroids or Ivan Manfredi
  cited boolean not null default false,       -- a source/link points at inboundonsteroids.com
  our_urls text[] not null default '{}',
  top_domains text[] not null default '{}',   -- the domains the answer leaned on, in order
  answer_excerpt text,
  model text,
  error text
);
create index if not exists site_ai_checks_run_at on public.site_ai_checks (run_at desc);
alter table public.site_ai_checks enable row level security;

create or replace function public.operator_site_ai_checks()
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_temp' as $$
begin
  perform public.anna_assert_operator();
  return (
    with last_run as (select run_id, max(run_at) at from public.site_ai_checks group by run_id order by 2 desc limit 1),
    rows as (select c.* from public.site_ai_checks c join last_run l using (run_id))
    select jsonb_build_object(
      'run_at', (select at from last_run),
      'runs', (select count(distinct run_id) from public.site_ai_checks),
      'checks', coalesce((select jsonb_agg(jsonb_build_object(
          'engine', engine, 'question', question, 'mentioned', mentioned, 'cited', cited,
          'our_urls', our_urls, 'top_domains', top_domains[1:5], 'error', error,
          'ever_cited', exists(select 1 from public.site_ai_checks h where h.question = r.question and h.engine = r.engine and (h.cited or h.mentioned))
        ) order by question, engine) from rows r), '[]'::jsonb)
    )
  );
end $$;
revoke all on function public.operator_site_ai_checks() from public, anon;
grant execute on function public.operator_site_ai_checks() to authenticated, service_role;
