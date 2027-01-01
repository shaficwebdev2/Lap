-- Provider OAuth/access credentials are encrypted by the API/worker before
-- storage. Authenticated clients receive no table privileges or RLS policy.
create table if not exists public.integration_credentials (
  tenant_id uuid not null,
  integration_id uuid not null,
  ciphertext text not null,
  nonce text not null,
  auth_tag text not null,
  key_version integer not null default 1 check (key_version = 1),
  updated_at timestamptz not null default now(),
  primary key (tenant_id,integration_id),
  constraint integration_credentials_integration_fkey
    foreign key (tenant_id,integration_id)
    references public.integrations(tenant_id,id) on delete cascade,
  constraint integration_credentials_ciphertext_nonempty check (length(ciphertext)>0),
  constraint integration_credentials_nonce_format check (nonce ~ '^[A-Za-z0-9+/]{16}$'),
  constraint integration_credentials_tag_format check (auth_tag ~ '^[A-Za-z0-9+/]{22}==$')
);
alter table public.integration_credentials enable row level security;
revoke all on table public.integration_credentials from public,anon,authenticated;
grant all on table public.integration_credentials to service_role;
