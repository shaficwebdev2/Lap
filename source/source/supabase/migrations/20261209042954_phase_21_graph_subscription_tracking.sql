alter table public.integrations add column if not exists graph_subscription_id text;
alter table public.integrations add column if not exists graph_subscription_expires_at timestamptz;
create unique index if not exists integrations_graph_subscription_id_uidx
on public.integrations(graph_subscription_id) where graph_subscription_id is not null;
create index if not exists integrations_graph_subscription_expiry_idx
on public.integrations(graph_subscription_expires_at) where graph_subscription_id is not null;
