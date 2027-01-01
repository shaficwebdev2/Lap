-- Phase 150/152: durable worker liveness evidence. Heartbeats contain no secrets,
-- document metadata, tenant data, or provider payloads.
create table if not exists public.worker_heartbeats (
  worker_id text primary key check (length(worker_id) between 3 and 160),
  service_name text not null default 'lap-worker' check (length(service_name) <= 80),
  status text not null default 'starting' check (status in ('starting','healthy','degraded','stopping','stopped')),
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  capabilities jsonb not null default '{}'::jsonb check (jsonb_typeof(capabilities) = 'object'),
  updated_at timestamptz not null default now()
);
create index if not exists worker_heartbeats_last_seen_idx on public.worker_heartbeats(last_seen_at desc);
alter table public.worker_heartbeats enable row level security;
revoke all on public.worker_heartbeats from anon, authenticated;
grant select, insert, update on public.worker_heartbeats to service_role;
