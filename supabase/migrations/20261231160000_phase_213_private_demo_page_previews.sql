begin;

create table if not exists public.platform_demo_document_page_previews (
  id uuid primary key default gen_random_uuid(),
  demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
  demo_document_id uuid not null references public.platform_demo_documents(id) on delete restrict,
  consent_id uuid not null references public.platform_prospect_consents(id) on delete restrict,
  page_number integer not null check (page_number between 1 and 100),
  storage_key text not null check (length(storage_key) between 1 and 900),
  sha256_hex text not null check (sha256_hex ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(demo_document_id,consent_id,page_number)
);
create index if not exists platform_demo_page_previews_expiry_idx
  on public.platform_demo_document_page_previews(expires_at);
alter table public.platform_demo_document_page_previews enable row level security;
revoke all on public.platform_demo_document_page_previews from anon,authenticated;
grant select,insert,update,delete on public.platform_demo_document_page_previews to service_role;

commit;
