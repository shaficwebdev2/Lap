-- Durable outbox leases. Test on a disposable development DB before any deployment.
begin;
alter table public.outbox
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists next_attempt_at timestamptz not null default now(),
  add column if not exists last_attempt_at timestamptz,
  add column if not exists max_attempts integer not null default 12
    check (max_attempts between 1 and 50),
  add column if not exists dead_lettered_at timestamptz;
create index if not exists outbox_dispatchable_idx
  on public.outbox(next_attempt_at, created_at)
  where published_at is null and dead_lettered_at is null;
create index if not exists outbox_expired_lease_idx
  on public.outbox(lease_expires_at)
  where published_at is null and lease_token is not null;
revoke all on public.outbox from anon, authenticated;
commit;
