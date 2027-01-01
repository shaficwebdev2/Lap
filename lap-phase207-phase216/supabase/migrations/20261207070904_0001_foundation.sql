-- Foundation schema. Apply only to a NEW Supabase development project.
-- Depends on Supabase auth.users and auth.uid().
begin;
create extension if not exists pgcrypto;
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

create table public.tenants (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(trim(name)) between 1 and 200),
 slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
 status text not null default 'pending' check (status in ('pending','active','suspended','closed')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.roles (
 id uuid primary key default gen_random_uuid(), code text not null unique, name text not null,
 scope text not null check (scope in ('tenant','platform'))
);
create table public.permissions (code text primary key, description text not null);
create table public.role_permissions (
 role_id uuid not null references public.roles(id) on delete restrict,
 permission_code text not null references public.permissions(code) on delete restrict,
 primary key (role_id, permission_code)
);
create table public.tenant_memberships (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 status text not null default 'invited' check (status in ('invited','active','suspended','revoked')),
 created_at timestamptz not null default now(),
 unique (tenant_id,user_id), unique (tenant_id,id)
);
create table public.membership_roles (
 tenant_id uuid not null, membership_id uuid not null,
 role_id uuid not null references public.roles(id) on delete restrict,
 primary key (tenant_id,membership_id,role_id),
 foreign key (tenant_id,membership_id)
   references public.tenant_memberships(tenant_id,id) on delete cascade
);
create table public.integrations (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 channel text not null check (channel in ('whatsapp','email','manual')),
 provider text not null, external_account_ref text,
 status text not null default 'pending' check (status in ('pending','active','disabled','error')),
 secret_ref text, config_version integer not null default 1 check (config_version > 0),
 created_at timestamptz not null default now(), unique (tenant_id,id)
);
create table public.inbound_events (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, integration_id uuid not null,
 provider text not null, provider_event_id text not null, idempotency_key text not null,
 channel text not null check (channel in ('whatsapp','email','manual')),
 received_at timestamptz not null, payload_metadata jsonb not null default '{}'::jsonb,
 status text not null default 'registered'
   check (status in ('registered','processing','processed','failed','quarantined')),
 correlation_id text not null, created_at timestamptz not null default now(),
 unique (tenant_id,id), unique (integration_id,provider,provider_event_id),
 foreign key (tenant_id,integration_id) references public.integrations(tenant_id,id) on delete restrict
);
create table public.inbound_attachments (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, inbound_event_id uuid not null,
 provider_attachment_id text, original_filename text not null, declared_media_type text,
 declared_size_bytes bigint check (declared_size_bytes is null or declared_size_bytes >= 0),
 status text not null default 'registered'
   check (status in ('registered','stored','scan_pending','quarantined','failed')),
 created_at timestamptz not null default now(), unique (tenant_id,id),
 foreign key (tenant_id,inbound_event_id) references public.inbound_events(tenant_id,id) on delete restrict
);
create table public.documents (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 source_attachment_id uuid, document_type text not null default 'unknown',
 current_version integer not null default 1 check (current_version > 0),
 created_at timestamptz not null default now(), unique (tenant_id,id),
 foreign key (tenant_id,source_attachment_id)
   references public.inbound_attachments(tenant_id,id) on delete restrict
);
create table public.document_versions (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, document_id uuid not null,
 version_number integer not null check (version_number > 0), storage_bucket text not null,
 storage_object_key text not null, sha256_hex text not null check (sha256_hex ~ '^[a-f0-9]{64}$'),
 byte_size bigint not null check (byte_size >= 0), detected_media_type text not null,
 immutable boolean not null default true check (immutable), created_at timestamptz not null default now(),
 unique (tenant_id,id), unique (tenant_id,document_id,version_number),
 unique (storage_bucket,storage_object_key),
 foreign key (tenant_id,document_id) references public.documents(tenant_id,id) on delete restrict
);
create table public.outbox (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 event_type text not null, schema_version integer not null default 1 check (schema_version > 0),
 aggregate_type text not null, aggregate_id uuid not null, payload jsonb not null,
 correlation_id text not null, available_at timestamptz not null default now(), published_at timestamptz,
 publish_attempts integer not null default 0 check (publish_attempts >= 0), last_error_code text,
 created_at timestamptz not null default now()
);
create table public.jobs (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 entity_type text not null, entity_id uuid not null, stage text not null,
 input_version integer not null check (input_version > 0),
 config_version integer not null check (config_version > 0), idempotency_key text not null,
 status text not null default 'queued'
   check (status in ('queued','leased','succeeded','retry_wait','dead_letter','cancelled')),
 attempts integer not null default 0 check (attempts >= 0),
 max_attempts integer not null default 5 check (max_attempts between 1 and 20),
 lease_owner text, lease_expires_at timestamptz, heartbeat_at timestamptz,
 available_at timestamptz not null default now(), last_error_code text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique (tenant_id,idempotency_key), unique (tenant_id,id)
);
create table public.audit_events (
 id uuid primary key default gen_random_uuid(), tenant_id uuid references public.tenants(id) on delete restrict,
 actor_user_id uuid references auth.users(id) on delete set null,
 actor_kind text not null check (actor_kind in ('user','system','platform_support')),
 action text not null, object_type text not null, object_id uuid, reason text,
 before_hash text, after_hash text, request_id text, correlation_id text,
 metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);

create index inbound_events_tenant_created_idx on public.inbound_events(tenant_id,created_at desc);
create index inbound_events_status_idx on public.inbound_events(tenant_id,status,created_at);
create index attachments_event_idx on public.inbound_attachments(tenant_id,inbound_event_id);
create index documents_tenant_created_idx on public.documents(tenant_id,created_at desc);
create index outbox_pending_idx on public.outbox(available_at,created_at) where published_at is null;
create index jobs_available_idx on public.jobs(status,available_at,created_at)
 where status in ('queued','retry_wait');
create index jobs_expired_lease_idx on public.jobs(lease_expires_at) where status='leased';
create index audit_tenant_created_idx on public.audit_events(tenant_id,created_at desc);

create or replace function app_private.is_active_tenant_member(target_tenant uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists(select 1 from public.tenant_memberships m
   where m.tenant_id=target_tenant and m.user_id=(select auth.uid()) and m.status='active');
$$;
revoke all on function app_private.is_active_tenant_member(uuid) from public;
grant usage on schema app_private to authenticated;
grant execute on function app_private.is_active_tenant_member(uuid) to authenticated;

alter table public.tenants enable row level security;
alter table public.tenant_memberships enable row level security;
alter table public.membership_roles enable row level security;
alter table public.integrations enable row level security;
alter table public.inbound_events enable row level security;
alter table public.inbound_attachments enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.outbox enable row level security;
alter table public.jobs enable row level security;
alter table public.audit_events enable row level security;

create policy tenants_member_read on public.tenants for select to authenticated
 using (app_private.is_active_tenant_member(id));
create policy memberships_member_read on public.tenant_memberships for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy membership_roles_member_read on public.membership_roles for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy integrations_member_read on public.integrations for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy inbound_events_member_read on public.inbound_events for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy inbound_attachments_member_read on public.inbound_attachments for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy documents_member_read on public.documents for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy document_versions_member_read on public.document_versions for select to authenticated
 using (app_private.is_active_tenant_member(tenant_id));
create policy audit_events_member_read on public.audit_events for select to authenticated
 using (tenant_id is not null and app_private.is_active_tenant_member(tenant_id));

-- No browser write policies yet. Backend authorization must be implemented before write routes.
revoke all on all tables in schema public from anon,authenticated;
grant select on public.tenants,public.tenant_memberships,public.membership_roles,public.integrations,
 public.inbound_events,public.inbound_attachments,public.documents,public.document_versions,
 public.audit_events to authenticated;

create or replace function app_private.reject_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'audit_events is append-only'; end;
$$;
create trigger audit_events_append_only before update or delete on public.audit_events
 for each row execute function app_private.reject_audit_mutation();
commit;
