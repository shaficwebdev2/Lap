-- Platform owner control plane. All writes are performed by the server using service_role
-- after validating the caller's Supabase JWT and platform-admin role.
create table if not exists public.platform_admin_registry (
  user_id uuid primary key references auth.users(id) on delete restrict,
  role text not null check (role in ('owner','administrator','support','analyst')),
  status text not null default 'active' check (status in ('pending','active','suspended','revoked')),
  display_label text,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index if not exists platform_admin_registry_status_role_idx on public.platform_admin_registry(status, role);

create table if not exists public.platform_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  value_type text not null check (value_type in ('string','integer','boolean','object')),
  description text not null,
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_setting_versions (
  id uuid primary key default gen_random_uuid(),
  setting_key text not null,
  version integer not null,
  setting_value jsonb not null,
  changed_by uuid references auth.users(id) on delete set null,
  change_reason text not null check (length(trim(change_reason)) between 10 and 500),
  created_at timestamptz not null default now(),
  unique(setting_key, version)
);
create index if not exists platform_setting_versions_key_created_idx on public.platform_setting_versions(setting_key, created_at desc);

create table if not exists public.platform_support_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  opened_by uuid not null references auth.users(id) on delete restrict,
  purpose text not null check (length(trim(purpose)) between 20 and 500),
  scope text not null default 'metadata_read_only' check (scope = 'metadata_read_only'),
  status text not null default 'active' check (status in ('active','closed','expired')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at timestamptz,
  closed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (expires_at > starts_at and expires_at <= starts_at + interval '60 minutes')
);
create index if not exists platform_support_sessions_tenant_status_idx on public.platform_support_sessions(tenant_id, status, expires_at desc);

create table if not exists public.platform_admin_audit (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists platform_admin_audit_created_idx on public.platform_admin_audit(created_at desc);

alter table public.platform_admin_registry enable row level security;
alter table public.platform_settings enable row level security;
alter table public.platform_setting_versions enable row level security;
alter table public.platform_support_sessions enable row level security;
alter table public.platform_admin_audit enable row level security;

revoke all on public.platform_admin_registry, public.platform_settings, public.platform_setting_versions, public.platform_support_sessions, public.platform_admin_audit from anon, authenticated;
grant select, insert, update, delete on public.platform_admin_registry, public.platform_settings, public.platform_setting_versions, public.platform_support_sessions, public.platform_admin_audit to service_role;

comment on table public.platform_admin_registry is 'Server-only platform administrator registry. Never expose through client-side Data API.';
comment on table public.platform_settings is 'Allowlisted non-secret platform settings; deployment secrets remain in Render environment.';
comment on table public.platform_support_sessions is 'Time-limited support access records; these records do not themselves grant tenant permissions.';

-- Atomic, service-role-only control-plane mutations: state, version history and audit commit together.
create or replace function public.platform_admin_registry_grant(
  p_user_id uuid, p_role text, p_display_label text, p_actor_user_id uuid, p_reason text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_row public.platform_admin_registry;
begin
  if p_role not in ('administrator','support','analyst') or length(trim(coalesce(p_reason,''))) < 10 then raise exception 'INVALID_ADMIN_REGISTRATION'; end if;
  insert into public.platform_admin_registry(user_id,role,status,display_label,granted_by)
  values(p_user_id,p_role,'active',nullif(left(trim(coalesce(p_display_label,'')),100),''),p_actor_user_id)
  returning * into v_row;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'admin.granted','platform_admin',p_user_id::text,trim(p_reason),jsonb_build_object('role',p_role));
  return jsonb_build_object('user_id',v_row.user_id,'role',v_row.role,'status',v_row.status,'display_label',v_row.display_label,'granted_at',v_row.granted_at);
end; $$;

create or replace function public.platform_admin_registry_set_status(
  p_user_id uuid, p_status text, p_actor_user_id uuid, p_reason text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_row public.platform_admin_registry;
begin
  if p_status not in ('active','suspended','revoked') or length(trim(coalesce(p_reason,''))) < 10 or p_user_id = p_actor_user_id then raise exception 'INVALID_ADMIN_STATUS_CHANGE'; end if;
  update public.platform_admin_registry set status=p_status,updated_at=now() where user_id=p_user_id returning * into v_row;
  if not found then raise exception 'PLATFORM_ADMIN_NOT_FOUND'; end if;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'admin.status_changed','platform_admin',p_user_id::text,trim(p_reason),jsonb_build_object('status',p_status));
  return jsonb_build_object('user_id',v_row.user_id,'role',v_row.role,'status',v_row.status);
end; $$;

create or replace function public.platform_admin_set_setting(
  p_setting_key text, p_setting_value jsonb, p_value_type text, p_description text, p_actor_user_id uuid, p_reason text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_version integer; v_row public.platform_settings;
begin
  if p_value_type not in ('string','integer','boolean','object') or length(trim(coalesce(p_reason,''))) < 10 then raise exception 'INVALID_PLATFORM_SETTING'; end if;
  insert into public.platform_settings as current_setting(setting_key,setting_value,value_type,description,version,updated_by,updated_at)
  values(p_setting_key,p_setting_value,p_value_type,left(coalesce(p_description,p_setting_key),160),1,p_actor_user_id,now())
  on conflict(setting_key) do update set setting_value=excluded.setting_value,value_type=excluded.value_type,description=excluded.description,version=current_setting.version+1,updated_by=excluded.updated_by,updated_at=now()
  returning * into v_row;
  v_version := v_row.version;
  insert into public.platform_setting_versions(setting_key,version,setting_value,changed_by,change_reason)
  values(p_setting_key,v_version,p_setting_value,p_actor_user_id,trim(p_reason));
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'setting.updated','platform_setting',p_setting_key,trim(p_reason),jsonb_build_object('version',v_version,'value_type',p_value_type));
  return to_jsonb(v_row);
end; $$;

create or replace function public.platform_admin_support_session_open(
  p_tenant_id uuid, p_actor_user_id uuid, p_purpose text, p_duration_minutes integer
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_row public.platform_support_sessions;
begin
  if length(trim(coalesce(p_purpose,''))) < 20 or p_duration_minutes < 5 or p_duration_minutes > 60 then raise exception 'INVALID_SUPPORT_SESSION'; end if;
  insert into public.platform_support_sessions(tenant_id,opened_by,purpose,scope,expires_at)
  values(p_tenant_id,p_actor_user_id,trim(p_purpose),'metadata_read_only',now()+make_interval(mins=>p_duration_minutes)) returning * into v_row;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'support_session.opened','tenant',p_tenant_id::text,trim(p_purpose),jsonb_build_object('session_id',v_row.id,'scope','metadata_read_only','expires_at',v_row.expires_at));
  return to_jsonb(v_row);
end; $$;

create or replace function public.platform_admin_support_session_close(
  p_session_id uuid, p_actor_user_id uuid, p_reason text
) returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_row public.platform_support_sessions;
begin
  if length(trim(coalesce(p_reason,''))) < 10 then raise exception 'SUPPORT_SESSION_CLOSE_REASON_REQUIRED'; end if;
  update public.platform_support_sessions set status='closed',closed_at=now(),closed_by=p_actor_user_id
  where id=p_session_id and opened_by=p_actor_user_id and status='active' returning * into v_row;
  if not found then raise exception 'ACTIVE_SUPPORT_SESSION_NOT_FOUND'; end if;
  insert into public.platform_admin_audit(actor_user_id,action,target_type,target_id,reason,metadata)
  values(p_actor_user_id,'support_session.closed','support_session',v_row.id::text,trim(p_reason),jsonb_build_object('tenant_id',v_row.tenant_id));
  return to_jsonb(v_row);
end; $$;

revoke all on function public.platform_admin_registry_grant(uuid,text,text,uuid,text) from public, anon, authenticated;
revoke all on function public.platform_admin_registry_set_status(uuid,text,uuid,text) from public, anon, authenticated;
revoke all on function public.platform_admin_set_setting(text,jsonb,text,text,uuid,text) from public, anon, authenticated;
revoke all on function public.platform_admin_support_session_open(uuid,uuid,text,integer) from public, anon, authenticated;
revoke all on function public.platform_admin_support_session_close(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.platform_admin_registry_grant(uuid,text,text,uuid,text) to service_role;
grant execute on function public.platform_admin_registry_set_status(uuid,text,uuid,text) to service_role;
grant execute on function public.platform_admin_set_setting(text,jsonb,text,text,uuid,text) to service_role;
grant execute on function public.platform_admin_support_session_open(uuid,uuid,text,integer) to service_role;
grant execute on function public.platform_admin_support_session_close(uuid,uuid,text) to service_role;
