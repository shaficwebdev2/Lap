-- Phase 41: tenant-isolated format onboarding sessions and immutable sample registry.
-- Raw sample objects are private and service-role-only; APIs enforce tenant permissions.
create table if not exists public.format_onboarding_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 160),
  change_reason text check (change_reason is null or length(trim(change_reason)) between 1 and 500),
  status text not null default 'collecting_samples' check (status in ('collecting_samples','queued','analysing','analysis_ready','analysis_failed','mapping','testing','awaiting_approval','published','cancelled')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id,id)
);
create index if not exists format_onboarding_sessions_tenant_created_idx
  on public.format_onboarding_sessions(tenant_id,created_at desc);

create table if not exists public.format_onboarding_samples (
  id uuid primary key,
  tenant_id uuid not null,
  session_id uuid not null,
  original_filename text not null check (length(original_filename) between 1 and 240),
  extension text not null,
  format text not null check (format in ('csv','xlsx','xml','xsd','pdf','image','docx','text')),
  detected_media_type text not null,
  declared_media_type text,
  byte_size bigint not null check (byte_size between 1 and 52428800),
  sha256_hex text not null check (sha256_hex ~ '^[a-f0-9]{64}$'),
  storage_bucket text not null default 'format-samples' check (storage_bucket='format-samples'),
  storage_object_key text not null unique,
  processing_strategy text not null check (processing_strategy in ('structural','text_then_ocr','ocr')),
  content_safety text not null check (content_safety in ('basic_content_checks_passed','quarantined_pending_archive_inspection')),
  scan_status text not null default 'pending' check (scan_status in ('pending','quarantined','clean','rejected')),
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (tenant_id,session_id) references public.format_onboarding_sessions(tenant_id,id) on delete cascade,
  unique (tenant_id,session_id,sha256_hex)
);
create index if not exists format_onboarding_samples_session_idx
  on public.format_onboarding_samples(tenant_id,session_id,created_at);

alter table public.format_onboarding_sessions enable row level security;
alter table public.format_onboarding_samples enable row level security;
revoke all on public.format_onboarding_sessions from anon,authenticated;
revoke all on public.format_onboarding_samples from anon,authenticated;
grant all on public.format_onboarding_sessions to service_role;
grant all on public.format_onboarding_samples to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('format-samples','format-samples',false,52428800,
 array['text/csv','application/xml','text/xml','application/pdf','image/png','image/jpeg','image/tiff','image/webp','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain','application/octet-stream'])
on conflict(id) do update set public=false,file_size_limit=52428800,allowed_mime_types=excluded.allowed_mime_types;
-- No browser role receives storage object privileges. The server uses its service key only
-- after authenticateReviewRequest + requireTenantPermission + tenant/session checks.
