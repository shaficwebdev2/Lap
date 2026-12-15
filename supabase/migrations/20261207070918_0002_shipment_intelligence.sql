-- Core shipment/review primitives. Apply after 0001 in a development environment.
begin;
create table public.source_messages (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 inbound_event_id uuid not null, provider_message_id text, thread_reference text, sender_reference text,
 subject_or_caption text, received_at timestamptz not null, created_at timestamptz not null default now(),
 unique(tenant_id,id), foreign key(tenant_id,inbound_event_id)
 references public.inbound_events(tenant_id,id) on delete restrict
);
create table public.shipments (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id) on delete restrict,
 display_reference text, state text not null default 'received' check(state in ('received','processing','needs_information','needs_review','ready_for_approval','approved','output_generated','exception')),
 current_revision integer not null default 1 check(current_revision>0), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(tenant_id,id)
);
create table public.shipment_revisions (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 revision_number integer not null check(revision_number>0), revision_hash text not null check(revision_hash ~ '^[a-f0-9]{64}$'),
 canonical_data jsonb not null, created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), unique(tenant_id,id), unique(tenant_id,shipment_id,revision_number),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict
);
create table public.shipment_documents (
 tenant_id uuid not null, shipment_id uuid not null, document_id uuid not null,
 relationship text not null default 'supporting', linked_at timestamptz not null default now(),
 primary key(tenant_id,shipment_id,document_id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,document_id) references public.documents(tenant_id,id) on delete restrict
);
create table public.bills_of_lading (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 bill_type text not null check(bill_type in ('MASTER','HOUSE')), source_number text not null,
 normalized_number text not null, parent_master_id uuid,
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,parent_master_id) references public.bills_of_lading(tenant_id,id) on delete restrict,
 check((bill_type='MASTER' and parent_master_id is null) or (bill_type='HOUSE' and parent_master_id is not null))
);
create table public.shipment_parties (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 party_role text not null check(party_role in ('shipper','consignee','notify_party','carrier','agent')),
 source_name text not null, normalized_name text, source_address text,
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict
);
create table public.containers (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 source_number text not null, normalized_number text not null, created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict
);
create table public.seals (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, container_id uuid not null,
 source_number text not null, created_at timestamptz not null default now(),
 foreign key(tenant_id,container_id) references public.containers(tenant_id,id) on delete restrict
);
create table public.conflicts (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 revision_number integer not null, field_name text not null, severity text not null check(severity in ('info','warning','blocker')),
 candidate_values jsonb not null, status text not null default 'open' check(status in ('open','resolved','accepted_with_reason')),
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict
);
create table public.validation_runs (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 revision_number integer not null, ruleset_version integer not null check(ruleset_version>0), status text not null,
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict
);
create table public.validation_issues (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, validation_run_id uuid not null,
 code text not null, field_name text, severity text not null check(severity in ('info','warning','blocker')),
 message text not null, resolved_at timestamptz,
 foreign key(tenant_id,validation_run_id) references public.validation_runs(tenant_id,id) on delete restrict
);
create table public.approvals (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 revision_number integer not null, revision_hash text not null, profile_id uuid, profile_version integer not null,
 validation_run_id uuid not null, actor_user_id uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(), unique(tenant_id,id),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,validation_run_id) references public.validation_runs(tenant_id,id) on delete restrict
);
create table public.outputs (
 id uuid primary key default gen_random_uuid(), tenant_id uuid not null, shipment_id uuid not null,
 approval_id uuid not null, output_type text not null check(output_type in ('xml','csv')),
 profile_or_template_version integer not null, generator_version text not null,
 storage_bucket text not null, storage_object_key text not null, sha256_hex text not null check(sha256_hex ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(), unique(tenant_id,id), unique(storage_bucket,storage_object_key),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id) on delete restrict,
 foreign key(tenant_id,approval_id) references public.approvals(tenant_id,id) on delete restrict
);
create index shipments_tenant_state_idx on public.shipments(tenant_id,state,updated_at desc);
create index revisions_shipment_idx on public.shipment_revisions(tenant_id,shipment_id,revision_number desc);
create index bl_number_idx on public.bills_of_lading(tenant_id,normalized_number);
create index container_number_idx on public.containers(tenant_id,normalized_number);
create index conflicts_open_idx on public.conflicts(tenant_id,shipment_id,status);
create index outputs_shipment_idx on public.outputs(tenant_id,shipment_id,created_at desc);

-- RLS: tenant membership gates reads; writes are server-mediated until explicit policies are designed.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['source_messages','shipments','shipment_revisions','shipment_documents','bills_of_lading','shipment_parties','containers','seals','conflicts','validation_runs','validation_issues','approvals','outputs'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (app_private.is_active_tenant_member(tenant_id))',t||'_member_read',t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
 END LOOP;
END $$;
commit;
