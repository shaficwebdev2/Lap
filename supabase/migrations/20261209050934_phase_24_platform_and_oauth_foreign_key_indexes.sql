create index if not exists oauth_authorization_states_tenant_id_idx on public.oauth_authorization_states(tenant_id);
create index if not exists oauth_authorization_states_actor_user_id_idx on public.oauth_authorization_states(actor_user_id);
create index if not exists platform_memberships_role_id_idx on public.platform_memberships(role_id);
create index if not exists platform_memberships_created_by_idx on public.platform_memberships(created_by) where created_by is not null;
