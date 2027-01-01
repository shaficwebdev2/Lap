-- Phases 90–99: prospect demo output, reporting, quotas, lifecycle, conversion and release evidence.
-- All records are platform-scoped. No production shipment tables or storage buckets are touched.

create table if not exists public.platform_demo_output_profiles (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 profile_version integer not null check(profile_version>0),
 profile_name text not null check(length(btrim(profile_name)) between 1 and 120),
 csv_columns jsonb,
 csv_options jsonb not null default '{}'::jsonb,
 xml_mapping jsonb,
 xsd_storage_object_key text,
 xsd_sha256_hex text,
 status text not null default 'draft' check(status in ('draft','verified','retired')),
 verification_reference text,
 verified_by uuid references auth.users(id) on delete restrict,
 verified_at timestamptz,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(demo_workspace_id,profile_version),
 check ((status='verified' and verification_reference is not null and verified_by is not null and verified_at is not null) or status<>'verified'),
 check (csv_columns is not null or xml_mapping is not null)
);
create index if not exists platform_demo_output_profiles_workspace_idx on public.platform_demo_output_profiles(demo_workspace_id,profile_version desc);
alter table public.platform_demo_output_profiles enable row level security;
revoke all on public.platform_demo_output_profiles from anon,authenticated;
grant select,insert on public.platform_demo_output_profiles to service_role;

create table if not exists public.platform_demo_output_previews (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 demo_document_id uuid not null references public.platform_demo_documents(id) on delete restrict,
 processing_run_id uuid not null references public.platform_demo_processing_runs(id) on delete restrict,
 output_profile_id uuid not null references public.platform_demo_output_profiles(id) on delete restrict,
 output_type text not null check(output_type in ('csv','xml')),
 source_sha256_hex text not null check(source_sha256_hex ~ '^[a-f0-9]{64}$'),
 output_sha256_hex text not null check(output_sha256_hex ~ '^[a-f0-9]{64}$'),
 output_content text not null check(length(output_content)<=10485760),
 watermark text not null check(watermark='DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION'),
 preview_only boolean not null default true check(preview_only),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now()
);
create index if not exists platform_demo_output_previews_workspace_idx on public.platform_demo_output_previews(demo_workspace_id,created_at desc);
alter table public.platform_demo_output_previews enable row level security;
revoke all on public.platform_demo_output_previews from anon,authenticated;
grant select,insert on public.platform_demo_output_previews to service_role;

create table if not exists public.platform_demo_usage (
 demo_workspace_id uuid primary key references public.platform_demo_workspaces(id) on delete restrict,
 upload_count bigint not null default 0 check(upload_count>=0),
 uploaded_bytes bigint not null default 0 check(uploaded_bytes>=0),
 processed_pages bigint not null default 0 check(processed_pages>=0),
 processing_jobs bigint not null default 0 check(processing_jobs>=0),
 output_previews bigint not null default 0 check(output_previews>=0),
 last_upload_at timestamptz,
 last_job_at timestamptz,
 updated_at timestamptz not null default now()
);
create table if not exists public.platform_demo_quota_policies (
 id boolean primary key default true check(id),
 max_documents integer not null default 25 check(max_documents between 1 and 500),
 max_total_bytes bigint not null default 262144000 check(max_total_bytes between 1048576 and 5368709120),
 max_pages bigint not null default 500 check(max_pages between 1 and 100000),
 max_jobs integer not null default 50 check(max_jobs between 1 and 10000),
 max_previews integer not null default 50 check(max_previews between 1 and 10000),
 max_runtime_seconds integer not null default 900 check(max_runtime_seconds between 30 and 7200),
 max_uploads_per_hour integer not null default 10 check(max_uploads_per_hour between 1 and 1000),
 updated_at timestamptz not null default now()
);
insert into public.platform_demo_quota_policies(id) values(true) on conflict(id) do nothing;
alter table public.platform_demo_usage enable row level security;
alter table public.platform_demo_quota_policies enable row level security;
revoke all on public.platform_demo_usage,public.platform_demo_quota_policies from anon,authenticated;
grant select,insert,update on public.platform_demo_usage to service_role;
grant select,insert,update on public.platform_demo_quota_policies to service_role;

create table if not exists public.platform_demo_conversions (
 id uuid primary key default gen_random_uuid(),
 prospect_id uuid not null unique references public.platform_prospects(id) on delete restrict,
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 tenant_id uuid not null unique references public.tenants(id) on delete restrict,
 owner_user_id uuid not null references auth.users(id) on delete restrict,
 converted_by uuid not null references auth.users(id) on delete restrict,
 configuration_transfer_authorized boolean not null default false,
 document_transfer_authorized boolean not null default false,
 created_at timestamptz not null default now()
);
alter table public.platform_demo_conversions enable row level security;
revoke all on public.platform_demo_conversions from anon,authenticated;
grant select,insert on public.platform_demo_conversions to service_role;

create table if not exists public.platform_demo_release_evidence (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid references public.platform_demo_workspaces(id) on delete restrict,
 gate_code text not null check(gate_code in ('isolation','recovery','e2e','security','privacy','operations','backup_restore','cost','release')),
 status text not null check(status in ('passed','blocked','waived')),
 evidence_reference text not null check(length(btrim(evidence_reference)) between 3 and 500),
 details jsonb not null default '{}'::jsonb,
 recorded_by uuid not null references auth.users(id) on delete restrict,
 recorded_at timestamptz not null default now(),
 check(status<>'waived' or length(coalesce(details->>'waiver_reason',''))>=10)
);
alter table public.platform_demo_release_evidence enable row level security;
revoke all on public.platform_demo_release_evidence from anon,authenticated;
grant select,insert on public.platform_demo_release_evidence to service_role;

-- Quota reservation is atomic and performed before storage/job work.
create or replace function public.platform_set_demo_workspace_lifecycle(p_actor_user_id uuid,p_demo_workspace_id uuid,p_action text,p_reason text,p_legal_hold boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype; v_next text;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason))<3 or length(p_reason)>1000 then raise exception 'DEMO_LIFECYCLE_REASON_REQUIRED' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if p_action='pause' then v_next:='paused'; elsif p_action='resume' then v_next:='ready'; elsif p_action='close' then v_next:='closed'; elsif p_action='expire' then v_next:='expired'; else raise exception 'INVALID_DEMO_LIFECYCLE_ACTION' using errcode='22023'; end if;
 if p_action='resume' and (v_workspace.expires_at<=now() or not exists(select 1 from public.platform_prospect_consents c where c.id=v_workspace.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()))) then raise exception 'DEMO_RESUME_REQUIRES_ACTIVE_CONSENT_AND_EXPIRY' using errcode='55000'; end if;
 if p_action in ('pause','resume') and v_workspace.status in ('closed','expired') then raise exception 'DEMO_WORKSPACE_TERMINAL_STATE' using errcode='55000'; end if;
 if p_action='resume' and (v_workspace.legal_hold or coalesce(p_legal_hold,v_workspace.legal_hold)) then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_RESUME' using errcode='55000'; end if;
 if p_action='close' and (v_workspace.legal_hold or coalesce(p_legal_hold,false)) then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_CLOSURE' using errcode='55000'; end if;
 if p_action='expire' and (v_workspace.legal_hold or coalesce(p_legal_hold,false)) then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_EXPIRY' using errcode='55000'; end if;
 update public.platform_demo_workspaces set status=v_next,closed_at=case when v_next='closed' then now() else null end,legal_hold=coalesce(p_legal_hold,legal_hold),updated_at=now() where id=p_demo_workspace_id returning * into v_workspace;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata) values(v_workspace.id,v_workspace.prospect_id,p_actor_user_id,'lifecycle_'||p_action,jsonb_build_object('reason',btrim(p_reason),'status',v_next,'legal_hold',v_workspace.legal_hold));
 return jsonb_build_object('workspace_id',v_workspace.id,'status',v_workspace.status,'legal_hold',v_workspace.legal_hold);
end;$function$;
revoke all on function public.platform_set_demo_workspace_lifecycle(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.platform_set_demo_workspace_lifecycle(uuid,uuid,text,text,boolean) to service_role;

create or replace function public.platform_convert_demo_prospect(p_actor_user_id uuid,p_demo_workspace_id uuid,p_owner_user_id uuid,p_tenant_name text,p_tenant_slug text,p_conversion_reason text,p_configuration_transfer_authorized boolean,p_document_transfer_authorized boolean)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype; v_consent public.platform_prospect_consents%rowtype; v_prospect public.platform_prospects%rowtype; v_tenant jsonb; v_conversion public.platform_demo_conversions%rowtype;
begin
 if p_actor_user_id is null or p_owner_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) or not exists(select 1 from auth.users where id=p_owner_user_id and email_confirmed_at is not null and deleted_at is null) then raise exception 'CONVERSION_ACTOR_AND_CONFIRMED_OWNER_REQUIRED' using errcode='42501'; end if;
 if p_conversion_reason is null or length(btrim(p_conversion_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status not in ('ready','paused','closed','expired') then raise exception 'DEMO_WORKSPACE_NOT_CONVERTIBLE' using errcode='55000'; end if;
 if v_workspace.legal_hold then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_CONVERSION' using errcode='55000'; end if;
 select * into v_prospect from public.platform_prospects where id=v_workspace.prospect_id for update;
 if not found then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
 if exists(select 1 from public.platform_demo_conversions where prospect_id=v_prospect.id) then raise exception 'PROSPECT_ALREADY_CONVERTED' using errcode='23505'; end if;
 if not exists(select 1 from public.platform_prospect_consents where id=v_workspace.consent_id and prospect_id=v_prospect.id) then raise exception 'DEMO_CONSENT_RECORD_NOT_FOUND' using errcode='55000'; end if;
 v_tenant:=public.platform_create_tenant_with_owner(p_actor_user_id,p_owner_user_id,p_tenant_name,p_tenant_slug,p_conversion_reason);
 insert into public.platform_demo_conversions(prospect_id,demo_workspace_id,tenant_id,owner_user_id,converted_by,configuration_transfer_authorized,document_transfer_authorized)
 values(v_prospect.id,v_workspace.id,(v_tenant->>'tenant_id')::uuid,p_owner_user_id,p_actor_user_id,coalesce(p_configuration_transfer_authorized,false),coalesce(p_document_transfer_authorized,false)) returning * into v_conversion;
 update public.platform_prospects set pipeline_status='converted',converted_tenant_id=v_conversion.tenant_id,updated_at=now() where id=v_prospect.id;
 update public.platform_demo_workspaces set status='closed',closed_at=now(),updated_at=now() where id=v_workspace.id and status<>'closed';
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(v_workspace.id,v_prospect.id,p_actor_user_id,'prospect_converted',v_conversion.id,jsonb_build_object('tenant_id',v_conversion.tenant_id,'configuration_transfer_authorized',v_conversion.configuration_transfer_authorized,'document_transfer_authorized',v_conversion.document_transfer_authorized,'demo_documents_transferred',false));
 return jsonb_build_object('conversion_id',v_conversion.id,'tenant',v_tenant,'demo_documents_transferred',false,'configuration_transfer_authorized',v_conversion.configuration_transfer_authorized,'document_transfer_authorized',v_conversion.document_transfer_authorized);
end;$function$;
revoke all on function public.platform_convert_demo_prospect(uuid,uuid,uuid,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.platform_convert_demo_prospect(uuid,uuid,uuid,text,text,text,boolean,boolean) to service_role;

-- Immutable output preview and release-evidence records.
create or replace function public.platform_record_demo_output_preview(p_actor_user_id uuid,p_demo_workspace_id uuid,p_demo_document_id uuid,p_processing_run_id uuid,p_output_profile_id uuid,p_output_type text,p_source_sha256_hex text,p_output_sha256_hex text,p_output_content text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype; v_document public.platform_demo_documents%rowtype; v_run public.platform_demo_processing_runs%rowtype; v_profile public.platform_demo_output_profiles%rowtype; v_preview public.platform_demo_output_previews%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found or v_workspace.status<>'ready' or v_workspace.expires_at<=now() then raise exception 'DEMO_WORKSPACE_NOT_ACTIVE' using errcode='55000'; end if;
 if not exists(select 1 from public.platform_prospect_consents c where c.id=v_workspace.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and 'process'=any(c.permitted_scopes) and 'display'=any(c.permitted_scopes)) then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 select * into v_document from public.platform_demo_documents where id=p_demo_document_id and demo_workspace_id=p_demo_workspace_id and upload_status='clean' and scan_status='clean' for update;
 if not found or v_document.sha256_hex<>p_source_sha256_hex then raise exception 'DEMO_DOCUMENT_SOURCE_HASH_MISMATCH' using errcode='55000'; end if;
 select * into v_run from public.platform_demo_processing_runs where id=p_processing_run_id and demo_workspace_id=p_demo_workspace_id and demo_document_id=p_demo_document_id and status='needs_review' for update;
 if not found then raise exception 'DEMO_PROCESSING_RUN_NOT_REVIEWABLE' using errcode='55000'; end if;
 select * into v_profile from public.platform_demo_output_profiles where id=p_output_profile_id and demo_workspace_id=p_demo_workspace_id and prospect_id=v_workspace.prospect_id and status='verified';
 if not found then raise exception 'VERIFIED_DEMO_OUTPUT_PROFILE_REQUIRED' using errcode='55000'; end if;
 if p_output_type not in ('csv','xml') or length(p_output_content)>10485760 or position('DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION' in p_output_content)=0 then raise exception 'INVALID_DEMO_OUTPUT_PREVIEW' using errcode='22023'; end if;
 insert into public.platform_demo_output_previews(demo_workspace_id,prospect_id,demo_document_id,processing_run_id,output_profile_id,output_type,source_sha256_hex,output_sha256_hex,output_content,watermark,created_by)
 values(p_demo_workspace_id,v_workspace.prospect_id,p_demo_document_id,p_processing_run_id,p_output_profile_id,p_output_type,p_source_sha256_hex,p_output_sha256_hex,p_output_content,'DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION',p_actor_user_id) returning * into v_preview;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'output_preview_generated',v_preview.id,jsonb_build_object('output_type',p_output_type,'output_sha256_hex',p_output_sha256_hex,'preview_only',true,'profile_version',v_profile.profile_version));
 return jsonb_build_object('id',v_preview.id,'output_type',v_preview.output_type,'output_sha256_hex',v_preview.output_sha256_hex,'created_at',v_preview.created_at,'preview_only',true);
end;$function$;
revoke all on function public.platform_record_demo_output_preview(uuid,uuid,uuid,uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.platform_record_demo_output_preview(uuid,uuid,uuid,uuid,uuid,text,text,text,text) to service_role;

-- Hard stop: no demo output endpoint has permission to call production submission or notification functions.
comment on table public.platform_demo_output_previews is 'Watermarked, immutable prospect-only previews. Never a customs filing or production shipment output.';
comment on table public.platform_demo_release_evidence is 'Evidence ledger for Phases 95–99. Presence of records alone does not imply a release gate passed.';

-- Atomic usage accounting. Triggers execute inside the same transaction as the insert,
-- so quota rejection cannot leave a partially-created upload/job/preview.
create or replace function app_private.enforce_demo_document_quota()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_policy public.platform_demo_quota_policies%rowtype; v_usage public.platform_demo_usage%rowtype;
begin
 select * into v_policy from public.platform_demo_quota_policies where id=true;
 insert into public.platform_demo_usage(demo_workspace_id) values(new.demo_workspace_id) on conflict do nothing;
 select * into v_usage from public.platform_demo_usage where demo_workspace_id=new.demo_workspace_id for update;
 if v_usage.upload_count>=v_policy.max_documents or v_usage.uploaded_bytes+new.byte_size>v_policy.max_total_bytes then raise exception 'DEMO_UPLOAD_QUOTA_EXCEEDED' using errcode='54000'; end if;
 if (select count(*) from public.platform_demo_documents where demo_workspace_id=new.demo_workspace_id and created_at>now()-interval '1 hour')>=v_policy.max_uploads_per_hour then raise exception 'DEMO_UPLOAD_RATE_LIMITED' using errcode='54000'; end if;
 update public.platform_demo_usage set upload_count=upload_count+1,uploaded_bytes=uploaded_bytes+new.byte_size,last_upload_at=now(),updated_at=now() where demo_workspace_id=new.demo_workspace_id;
 return new;
end;$function$;
create trigger platform_demo_document_quota_before_insert before insert on public.platform_demo_documents for each row execute function app_private.enforce_demo_document_quota();

create or replace function app_private.enforce_demo_job_quota()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_policy public.platform_demo_quota_policies%rowtype; v_usage public.platform_demo_usage%rowtype;
begin
 select * into v_policy from public.platform_demo_quota_policies where id=true;
 insert into public.platform_demo_usage(demo_workspace_id) values(new.demo_workspace_id) on conflict do nothing;
 select * into v_usage from public.platform_demo_usage where demo_workspace_id=new.demo_workspace_id for update;
 if v_usage.processing_jobs>=v_policy.max_jobs then raise exception 'DEMO_JOB_QUOTA_EXCEEDED' using errcode='54000'; end if;
 update public.platform_demo_usage set processing_jobs=processing_jobs+1,last_job_at=now(),updated_at=now() where demo_workspace_id=new.demo_workspace_id;
 return new;
end;$function$;
create trigger platform_demo_job_quota_before_insert before insert on public.platform_demo_processing_jobs for each row execute function app_private.enforce_demo_job_quota();

create or replace function app_private.enforce_demo_preview_quota()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_policy public.platform_demo_quota_policies%rowtype; v_usage public.platform_demo_usage%rowtype;
begin
 select * into v_policy from public.platform_demo_quota_policies where id=true;
 insert into public.platform_demo_usage(demo_workspace_id) values(new.demo_workspace_id) on conflict do nothing;
 select * into v_usage from public.platform_demo_usage where demo_workspace_id=new.demo_workspace_id for update;
 if v_usage.output_previews>=v_policy.max_previews then raise exception 'DEMO_PREVIEW_QUOTA_EXCEEDED' using errcode='54000'; end if;
 update public.platform_demo_usage set output_previews=output_previews+1,updated_at=now() where demo_workspace_id=new.demo_workspace_id;
 return new;
end;$function$;
create trigger platform_demo_preview_quota_before_insert before insert on public.platform_demo_output_previews for each row execute function app_private.enforce_demo_preview_quota();

alter table public.platform_demo_workspaces add column if not exists retention_due_at timestamptz;
create index if not exists platform_demo_retention_due_idx on public.platform_demo_workspaces(retention_due_at) where status in ('closed','expired') and legal_hold=false;

create or replace function public.platform_set_demo_retention_due(p_actor_user_id uuid,p_demo_workspace_id uuid,p_due_at timestamptz,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_due_at is null or p_due_at<now() or p_due_at>now()+interval '365 days' or p_reason is null or length(btrim(p_reason))<3 then raise exception 'INVALID_DEMO_RETENTION_SCHEDULE' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.legal_hold then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_RETENTION_CHANGE' using errcode='55000'; end if;
 if v_workspace.status not in ('closed','expired') then raise exception 'DEMO_RETENTION_REQUIRES_CLOSED_OR_EXPIRED_WORKSPACE' using errcode='55000'; end if;
 update public.platform_demo_workspaces set retention_due_at=p_due_at,updated_at=now() where id=p_demo_workspace_id returning * into v_workspace;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata) values(v_workspace.id,v_workspace.prospect_id,p_actor_user_id,'retention_scheduled',jsonb_build_object('retention_due_at',p_due_at,'reason',btrim(p_reason)));
 return jsonb_build_object('workspace_id',v_workspace.id,'retention_due_at',v_workspace.retention_due_at,'legal_hold',v_workspace.legal_hold);
end;$function$;
revoke all on function public.platform_set_demo_retention_due(uuid,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.platform_set_demo_retention_due(uuid,uuid,timestamptz,text) to service_role;

create or replace function public.platform_demo_release_gate_status(p_demo_workspace_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_required text[]:=array['isolation','recovery','e2e','security','privacy','operations','backup_restore','cost','release'];v_missing text[];v_blocked text[];
begin
 if p_demo_workspace_id is null or not exists(select 1 from public.platform_demo_workspaces where id=p_demo_workspace_id) then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 select array_agg(x.g) into v_missing from unnest(v_required) as x(g) where not exists(select 1 from public.platform_demo_release_evidence e where e.demo_workspace_id=p_demo_workspace_id and e.gate_code=x.g and e.status='passed');
 select array_agg(x.g) into v_blocked from unnest(v_required) as x(g) where exists(select 1 from public.platform_demo_release_evidence e where e.demo_workspace_id=p_demo_workspace_id and e.gate_code=x.g and e.status='blocked');
 return jsonb_build_object('release_ready',coalesce(array_length(v_missing,1),0)=0 and coalesce(array_length(v_blocked,1),0)=0,'missing_gates',coalesce(to_jsonb(v_missing),'[]'::jsonb),'blocked_gates',coalesce(to_jsonb(v_blocked),'[]'::jsonb),'worker_activation_authorized',false,'live_asycuda_submission_authorized',false,'note','Release evidence is necessary but does not itself deploy or activate any worker.');
end;$function$;
revoke all on function public.platform_demo_release_gate_status(uuid) from public,anon,authenticated;
grant execute on function public.platform_demo_release_gate_status(uuid) to service_role;

-- Expand the append-only event vocabulary for the new lifecycle and evidence actions.
alter table public.platform_demo_workspace_events drop constraint if exists platform_demo_workspace_events_event_type_check;
alter table public.platform_demo_workspace_events add constraint platform_demo_workspace_events_event_type_check check(event_type in (
 'documents_listed','preview_url_issued','processing_job_requested','review_opened','report_generated','workspace_activated','workspace_paused','workspace_closed','retention_action','processing_job_completed','processing_job_failed','field_decision_recorded',
 'lifecycle_pause','lifecycle_resume','lifecycle_close','lifecycle_expire','prospect_converted','output_preview_generated','output_profile_verified','retention_scheduled','demo_report_generated','output_preview_downloaded','release_evidence_recorded','processing_job_recovered','upload_reconciled','quota_policy_updated'
));

create or replace function public.platform_reclaim_expired_demo_jobs(p_limit integer default 50,p_retry_delay_seconds integer default 60)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_row record;v_count integer:=0;v_status text;v_active boolean;
begin
 if p_limit is null or p_limit not between 1 and 200 or p_retry_delay_seconds is null or p_retry_delay_seconds not between 5 and 3600 then raise exception 'INVALID_DEMO_RECOVERY_LIMIT' using errcode='22023'; end if;
 for v_row in select j.* from public.platform_demo_processing_jobs j where j.status='leased' and j.lease_expires_at<=now() order by j.lease_expires_at for update skip locked limit p_limit loop
  select exists(select 1 from public.platform_demo_workspaces w join public.platform_prospect_consents c on c.id=w.consent_id where w.id=v_row.demo_workspace_id and w.status='ready' and w.expires_at>now() and w.legal_hold=false and w.consent_id=v_row.consent_id and c.id=v_row.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes) into v_active;
  v_status:=case when not v_active then 'cancelled' when v_row.attempts>=v_row.max_attempts then 'dead_letter' else 'retry_wait' end;
  update public.platform_demo_processing_jobs set status=v_status,available_at=case when v_status='retry_wait' then now()+make_interval(secs=>p_retry_delay_seconds) else available_at end,lease_owner=null,lease_expires_at=null,last_error_code=case when not v_active then 'DEMO_SCOPE_REVOKED_DURING_LEASE' else 'DEMO_WORKER_LEASE_EXPIRED' end,updated_at=now() where id=v_row.id;
  update public.platform_demo_processing_runs set status=case when v_status='retry_wait' then 'queued' else 'failed' end,error_code=case when v_status='retry_wait' then null else case when not v_active then 'DEMO_SCOPE_REVOKED_DURING_LEASE' else 'DEMO_WORKER_LEASE_EXPIRED' end end,finished_at=case when v_status='retry_wait' then null else now() end,updated_at=now() where job_id=v_row.id and status in ('queued','running');
  insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(v_row.demo_workspace_id,v_row.prospect_id,v_row.created_by,'processing_job_recovered',v_row.id,jsonb_build_object('status',v_status,'attempts',v_row.attempts,'max_attempts',v_row.max_attempts,'actor_type','system_worker'));
  v_count:=v_count+1;
 end loop;
 return jsonb_build_object('recovered',v_count);
end;$function$;
revoke all on function public.platform_reclaim_expired_demo_jobs(integer,integer) from public,anon,authenticated;
grant execute on function public.platform_reclaim_expired_demo_jobs(integer,integer) to service_role;

create or replace function public.platform_expire_demo_workspaces(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_count integer;
begin
 if p_limit is null or p_limit not between 1 and 1000 then raise exception 'INVALID_DEMO_EXPIRY_LIMIT' using errcode='22023'; end if;
 with expired as (select id from public.platform_demo_workspaces where status in ('provisioning','ready','paused') and expires_at<=now() and legal_hold=false order by expires_at for update skip locked limit p_limit), changed as (update public.platform_demo_workspaces w set status='expired',updated_at=now() from expired e where w.id=e.id returning w.id,w.prospect_id)
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata) select changed.id,changed.prospect_id,w.created_by,'lifecycle_expire',jsonb_build_object('reason','workspace_expiry_reached','actor_type','system_worker') from changed join public.platform_demo_workspaces w using(id);
 get diagnostics v_count=row_count;
 return jsonb_build_object('expired',v_count);
end;$function$;
revoke all on function public.platform_expire_demo_workspaces(integer) from public,anon,authenticated;
grant execute on function public.platform_expire_demo_workspaces(integer) to service_role;

-- A failed storage write should not permanently consume the workspace's byte/document quota.
create or replace function app_private.release_failed_demo_upload_quota()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if old.upload_status<>'upload_failed' and new.upload_status='upload_failed' then
  update public.platform_demo_usage set upload_count=greatest(0,upload_count-1),uploaded_bytes=greatest(0,uploaded_bytes-new.byte_size),updated_at=now() where demo_workspace_id=new.demo_workspace_id;
 end if;
 return new;
end;$function$;
create trigger platform_demo_upload_failure_release_quota after update of upload_status on public.platform_demo_documents for each row execute function app_private.release_failed_demo_upload_quota();

-- Page and runtime limits are enforced by the worker and the database, not merely displayed in the UI.
alter table public.platform_demo_processing_runs add column if not exists page_count integer check(page_count is null or page_count between 1 and 10000);
create or replace function app_private.enforce_demo_page_quota()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_policy public.platform_demo_quota_policies%rowtype;v_usage public.platform_demo_usage%rowtype;v_pages bigint;
begin
 if new.extraction_payload is null or old.extraction_payload is not distinct from new.extraction_payload then return new; end if;
 v_pages:=greatest(1,least(10000,case when coalesce(new.extraction_payload->>'page_count','') ~ '^[0-9]{1,5}$' then (new.extraction_payload->>'page_count')::bigint else 1 end));
 select * into v_policy from public.platform_demo_quota_policies where id=true;
 insert into public.platform_demo_usage(demo_workspace_id) values(new.demo_workspace_id) on conflict do nothing;
 select * into v_usage from public.platform_demo_usage where demo_workspace_id=new.demo_workspace_id for update;
 if v_usage.processed_pages+v_pages>v_policy.max_pages then raise exception 'DEMO_PAGE_QUOTA_EXCEEDED' using errcode='54000'; end if;
 update public.platform_demo_usage set processed_pages=processed_pages+v_pages,updated_at=now() where demo_workspace_id=new.demo_workspace_id;
 new.page_count:=v_pages;
 return new;
end;$function$;
create trigger platform_demo_page_quota_before_update before update of extraction_payload on public.platform_demo_processing_runs for each row execute function app_private.enforce_demo_page_quota();

-- Separate transfer workflows do not exist yet: an authorization flag cannot silently trigger a partial transfer.
create or replace function public.platform_convert_demo_prospect(p_actor_user_id uuid,p_demo_workspace_id uuid,p_owner_user_id uuid,p_tenant_name text,p_tenant_slug text,p_conversion_reason text,p_configuration_transfer_authorized boolean,p_document_transfer_authorized boolean)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype; v_prospect public.platform_prospects%rowtype; v_tenant jsonb; v_conversion public.platform_demo_conversions%rowtype;
begin
 if p_actor_user_id is null or p_owner_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) or not exists(select 1 from auth.users where id=p_owner_user_id and email_confirmed_at is not null and deleted_at is null) then raise exception 'CONVERSION_ACTOR_AND_CONFIRMED_OWNER_REQUIRED' using errcode='42501'; end if;
 if p_conversion_reason is null or length(btrim(p_conversion_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023'; end if;
 if coalesce(p_configuration_transfer_authorized,false) or coalesce(p_document_transfer_authorized,false) then raise exception 'SEPARATE_TRANSFER_WORKFLOW_NOT_IMPLEMENTED' using errcode='55000'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status not in ('ready','paused','closed','expired') then raise exception 'DEMO_WORKSPACE_NOT_CONVERTIBLE' using errcode='55000'; end if;
 if v_workspace.legal_hold then raise exception 'DEMO_LEGAL_HOLD_BLOCKS_CONVERSION' using errcode='55000'; end if;
 select * into v_prospect from public.platform_prospects where id=v_workspace.prospect_id for update;
 if not found then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
 if exists(select 1 from public.platform_demo_conversions where prospect_id=v_prospect.id) then raise exception 'PROSPECT_ALREADY_CONVERTED' using errcode='23505'; end if;
 v_tenant:=public.platform_create_tenant_with_owner(p_actor_user_id,p_owner_user_id,p_tenant_name,p_tenant_slug,p_conversion_reason);
 insert into public.platform_demo_conversions(prospect_id,demo_workspace_id,tenant_id,owner_user_id,converted_by,configuration_transfer_authorized,document_transfer_authorized)
 values(v_prospect.id,v_workspace.id,(v_tenant->>'tenant_id')::uuid,p_owner_user_id,p_actor_user_id,false,false) returning * into v_conversion;
 update public.platform_prospects set pipeline_status='converted',converted_tenant_id=v_conversion.tenant_id,updated_at=now() where id=v_prospect.id;
 update public.platform_demo_workspaces set status='closed',closed_at=now(),updated_at=now() where id=v_workspace.id and status<>'closed';
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(v_workspace.id,v_prospect.id,p_actor_user_id,'prospect_converted',v_conversion.id,jsonb_build_object('tenant_id',v_conversion.tenant_id,'configuration_transfer_authorized',false,'document_transfer_authorized',false,'demo_documents_transferred',false));
 return jsonb_build_object('conversion_id',v_conversion.id,'tenant',v_tenant,'demo_documents_transferred',false,'configuration_transferred',false);
end;$function$;
revoke all on function public.platform_convert_demo_prospect(uuid,uuid,uuid,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.platform_convert_demo_prospect(uuid,uuid,uuid,text,text,text,boolean,boolean) to service_role;

-- Keep profile creation and its audit event in one database transaction.
create or replace function public.platform_create_demo_output_profile(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_profile_name text,p_csv_columns jsonb,p_csv_options jsonb,
 p_xml_mapping jsonb,p_xsd_storage_object_key text,p_xsd_sha256_hex text,p_verification_reference text,p_verification_confirmed boolean
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_profile public.platform_demo_output_profiles%rowtype;v_version integer;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_verification_confirmed is distinct from true or p_verification_reference is null or length(btrim(p_verification_reference)) not between 3 and 500 then raise exception 'PROFILE_VERIFICATION_CONFIRMATION_REQUIRED' using errcode='22023'; end if;
 if p_profile_name is null or length(btrim(p_profile_name)) not between 1 and 120 then raise exception 'INVALID_DEMO_OUTPUT_PROFILE_NAME' using errcode='22023'; end if;
 if p_csv_columns is null and p_xml_mapping is null then raise exception 'OUTPUT_PROFILE_NEEDS_CSV_OR_XML' using errcode='22023'; end if;
 if p_csv_columns is not null and jsonb_typeof(p_csv_columns)<>'array' then raise exception 'INVALID_DEMO_CSV_COLUMNS' using errcode='22023'; end if;
 if p_xml_mapping is not null and (jsonb_typeof(p_xml_mapping)<>'object' or p_xsd_storage_object_key is null or p_xsd_sha256_hex is null or p_xsd_sha256_hex !~ '^[a-f0-9]{64}$') then raise exception 'INVALID_DEMO_XML_PROFILE' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status<>'ready' or v_workspace.expires_at<=now() or v_workspace.legal_hold then raise exception 'DEMO_WORKSPACE_NOT_ACTIVE' using errcode='55000'; end if;
 if p_xml_mapping is not null and p_xsd_storage_object_key<>(v_workspace.storage_prefix||'schemas/'||p_xsd_sha256_hex||'.xsd') then raise exception 'DEMO_XSD_STORAGE_SCOPE_INVALID' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_prospect_consents c where c.id=v_workspace.consent_id and c.prospect_id=v_workspace.prospect_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['process','display']::text[] <@ c.permitted_scopes) then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 if (select count(*) from public.platform_demo_output_profiles where demo_workspace_id=p_demo_workspace_id)>=10 then raise exception 'DEMO_OUTPUT_PROFILE_LIMIT_REACHED' using errcode='54000'; end if;
 select coalesce(max(profile_version),0)+1 into v_version from public.platform_demo_output_profiles where demo_workspace_id=p_demo_workspace_id;
 insert into public.platform_demo_output_profiles(demo_workspace_id,prospect_id,profile_version,profile_name,csv_columns,csv_options,xml_mapping,xsd_storage_object_key,xsd_sha256_hex,status,verification_reference,verified_by,verified_at,created_by)
 values(p_demo_workspace_id,v_workspace.prospect_id,v_version,btrim(p_profile_name),p_csv_columns,coalesce(p_csv_options,'{}'::jsonb),p_xml_mapping,p_xsd_storage_object_key,p_xsd_sha256_hex,'verified',btrim(p_verification_reference),p_actor_user_id,now(),p_actor_user_id) returning * into v_profile;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'output_profile_verified',v_profile.id,jsonb_build_object('profile_version',v_version,'has_csv',p_csv_columns is not null,'has_xml',p_xml_mapping is not null,'verification_reference',btrim(p_verification_reference)));
 return to_jsonb(v_profile);
end;$function$;
revoke all on function public.platform_create_demo_output_profile(uuid,uuid,text,jsonb,jsonb,jsonb,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.platform_create_demo_output_profile(uuid,uuid,text,jsonb,jsonb,jsonb,text,text,text,boolean) to service_role;

create or replace function public.platform_record_demo_release_evidence(p_actor_user_id uuid,p_demo_workspace_id uuid,p_gate_code text,p_status text,p_evidence_reference text,p_details jsonb)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_evidence public.platform_demo_release_evidence%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_gate_code not in ('isolation','recovery','e2e','security','privacy','operations','backup_restore','cost','release') or p_status not in ('passed','blocked','waived') or p_evidence_reference is null or length(btrim(p_evidence_reference)) not between 3 and 500 or p_details is null or jsonb_typeof(p_details)<>'object' then raise exception 'INVALID_RELEASE_EVIDENCE' using errcode='22023'; end if;
 if p_status='waived' and length(coalesce(p_details->>'waiver_reason',''))<10 then raise exception 'RELEASE_EVIDENCE_WAIVER_REASON_REQUIRED' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 insert into public.platform_demo_release_evidence(demo_workspace_id,gate_code,status,evidence_reference,details,recorded_by) values(p_demo_workspace_id,p_gate_code,p_status,btrim(p_evidence_reference),p_details,p_actor_user_id) returning * into v_evidence;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'release_evidence_recorded',v_evidence.id,jsonb_build_object('gate_code',p_gate_code,'status',p_status));
 return to_jsonb(v_evidence);
end;$function$;
revoke all on function public.platform_record_demo_release_evidence(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.platform_record_demo_release_evidence(uuid,uuid,text,text,text,jsonb) to service_role;

create or replace function public.platform_update_demo_quota_policy(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_max_documents integer,p_max_total_bytes bigint,p_max_pages bigint,
 p_max_jobs integer,p_max_previews integer,p_max_runtime_seconds integer,p_max_uploads_per_hour integer
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_policy public.platform_demo_quota_policies%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 update public.platform_demo_quota_policies set max_documents=coalesce(p_max_documents,max_documents),max_total_bytes=coalesce(p_max_total_bytes,max_total_bytes),max_pages=coalesce(p_max_pages,max_pages),max_jobs=coalesce(p_max_jobs,max_jobs),max_previews=coalesce(p_max_previews,max_previews),max_runtime_seconds=coalesce(p_max_runtime_seconds,max_runtime_seconds),max_uploads_per_hour=coalesce(p_max_uploads_per_hour,max_uploads_per_hour),updated_at=now() where id=true returning * into v_policy;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata) values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'quota_policy_updated',jsonb_build_object('max_documents',v_policy.max_documents,'max_total_bytes',v_policy.max_total_bytes,'max_pages',v_policy.max_pages,'max_jobs',v_policy.max_jobs,'max_previews',v_policy.max_previews,'max_runtime_seconds',v_policy.max_runtime_seconds,'max_uploads_per_hour',v_policy.max_uploads_per_hour));
 return to_jsonb(v_policy);
end;$function$;
revoke all on function public.platform_update_demo_quota_policy(uuid,uuid,integer,bigint,bigint,integer,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.platform_update_demo_quota_policy(uuid,uuid,integer,bigint,bigint,integer,integer,integer,integer) to service_role;

revoke all on function app_private.enforce_demo_document_quota() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_job_quota() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_preview_quota() from public,anon,authenticated;
revoke all on function app_private.release_failed_demo_upload_quota() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_page_quota() from public,anon,authenticated;

-- Restrict direct service-role writes to RPCs that pair the mutation with its audit event.
revoke insert,update on public.platform_demo_output_profiles from service_role;
revoke insert on public.platform_demo_output_previews from service_role;
revoke insert on public.platform_demo_conversions from service_role;
revoke insert on public.platform_demo_release_evidence from service_role;
revoke insert,update on public.platform_demo_usage from service_role;
revoke insert,update on public.platform_demo_quota_policies from service_role;

create or replace function app_private.enforce_demo_extraction_payload_immutability()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if old.extraction_payload is not null and old.extraction_payload is distinct from new.extraction_payload then raise exception 'DEMO_EXTRACTION_PAYLOAD_IMMUTABLE' using errcode='55000'; end if;
 if new.extraction_payload is null or old.extraction_payload is not null then return new; end if;
 return new;
end;$function$;
create trigger platform_demo_extraction_payload_immutable before update of extraction_payload on public.platform_demo_processing_runs for each row execute function app_private.enforce_demo_extraction_payload_immutability();
revoke all on function app_private.enforce_demo_extraction_payload_immutability() from public,anon,authenticated;


-- Pin every prospect document/job/run/preview to the exact consent record active when it was created.
-- A later consent grant must never revive work created under an earlier withdrawn/expired grant.
alter table public.platform_demo_documents add column if not exists consent_id uuid references public.platform_prospect_consents(id) on delete restrict;
update public.platform_demo_documents d set consent_id=w.consent_id from public.platform_demo_workspaces w where w.id=d.demo_workspace_id and d.consent_id is null;
alter table public.platform_demo_documents alter column consent_id set not null;
alter table public.platform_demo_processing_jobs add column if not exists consent_id uuid references public.platform_prospect_consents(id) on delete restrict;
update public.platform_demo_processing_jobs j set consent_id=w.consent_id from public.platform_demo_workspaces w where w.id=j.demo_workspace_id and j.consent_id is null;
alter table public.platform_demo_processing_jobs alter column consent_id set not null;
alter table public.platform_demo_processing_runs add column if not exists consent_id uuid references public.platform_prospect_consents(id) on delete restrict;
update public.platform_demo_processing_runs r set consent_id=j.consent_id from public.platform_demo_processing_jobs j where j.id=r.job_id and r.consent_id is null;
alter table public.platform_demo_processing_runs alter column consent_id set not null;
alter table public.platform_demo_output_previews add column if not exists consent_id uuid references public.platform_prospect_consents(id) on delete restrict;
update public.platform_demo_output_previews p set consent_id=w.consent_id from public.platform_demo_workspaces w where w.id=p.demo_workspace_id and p.consent_id is null;
alter table public.platform_demo_output_previews alter column consent_id set not null;

create or replace function app_private.pin_demo_document_consent()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;
begin
 select * into v_workspace from public.platform_demo_workspaces where id=new.demo_workspace_id for update;
 if not found or v_workspace.status not in ('provisioning','ready') or v_workspace.expires_at<=now() or v_workspace.legal_hold then raise exception 'DEMO_WORKSPACE_NOT_ACTIVE' using errcode='55000'; end if;
 if not exists(select 1 from public.platform_prospect_consents c where c.id=v_workspace.consent_id and c.prospect_id=v_workspace.prospect_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes) then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 new.consent_id:=v_workspace.consent_id;return new;
end;$function$;
create trigger platform_demo_document_pin_consent before insert on public.platform_demo_documents for each row execute function app_private.pin_demo_document_consent();

create or replace function app_private.pin_demo_job_consent()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_document public.platform_demo_documents%rowtype;
begin
 select * into v_workspace from public.platform_demo_workspaces where id=new.demo_workspace_id for update;
 if not found or v_workspace.status<>'ready' or v_workspace.expires_at<=now() or v_workspace.legal_hold then raise exception 'DEMO_WORKSPACE_NOT_READY' using errcode='55000'; end if;
 select * into v_document from public.platform_demo_documents where id=new.demo_document_id and demo_workspace_id=new.demo_workspace_id and upload_status='clean' and scan_status='clean';
 if not found or v_document.consent_id<>v_workspace.consent_id then raise exception 'DEMO_DOCUMENT_CONSENT_SCOPE_MISMATCH' using errcode='55000'; end if;
 if not exists(select 1 from public.platform_prospect_consents c where c.id=v_workspace.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes) then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 new.consent_id:=v_workspace.consent_id;return new;
end;$function$;
create trigger platform_demo_job_pin_consent before insert on public.platform_demo_processing_jobs for each row execute function app_private.pin_demo_job_consent();

create or replace function app_private.pin_demo_run_consent()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_job public.platform_demo_processing_jobs%rowtype;
begin
 select * into v_job from public.platform_demo_processing_jobs where id=new.job_id and demo_workspace_id=new.demo_workspace_id and demo_document_id=new.demo_document_id;
 if not found then raise exception 'DEMO_PROCESSING_JOB_NOT_FOUND' using errcode='P0002'; end if;
 new.consent_id:=v_job.consent_id;return new;
end;$function$;
create trigger platform_demo_run_pin_consent before insert on public.platform_demo_processing_runs for each row execute function app_private.pin_demo_run_consent();

create or replace function app_private.enforce_demo_run_consent_on_completion()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if new.extraction_payload is not null and (not exists(select 1 from public.platform_demo_workspaces w join public.platform_prospect_consents c on c.id=w.consent_id where w.id=new.demo_workspace_id and w.consent_id=new.consent_id and c.id=new.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and w.status='ready' and w.expires_at>now() and w.legal_hold=false)) then raise exception 'DEMO_RUN_CONSENT_SCOPE_REVOKED' using errcode='55000'; end if;
 return new;
end;$function$;
create trigger platform_demo_run_consent_before_completion before update of extraction_payload on public.platform_demo_processing_runs for each row execute function app_private.enforce_demo_run_consent_on_completion();

create or replace function app_private.enforce_demo_decision_consent()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if not exists(select 1 from public.platform_demo_workspaces w join public.platform_prospect_consents c on c.id=w.consent_id join public.platform_demo_processing_runs r on r.demo_workspace_id=w.id where w.id=new.demo_workspace_id and w.consent_id=r.consent_id and r.id=new.processing_run_id and r.demo_document_id=new.demo_document_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and w.status='ready' and w.expires_at>now() and w.legal_hold=false) then raise exception 'DEMO_FIELD_DECISION_CONSENT_SCOPE_REVOKED' using errcode='55000'; end if;
 return new;
end;$function$;
create trigger platform_demo_decision_consent_before_insert before insert on public.platform_demo_field_decisions for each row execute function app_private.enforce_demo_decision_consent();

-- Replace the claim function so it never picks a job created under a different consent record.
create or replace function public.platform_claim_demo_processing_jobs(p_worker_id text,p_limit integer default 1,p_lease_seconds integer default 120)
returns setof jsonb language plpgsql security definer set search_path='' as $function$
begin
 if p_worker_id is null or length(btrim(p_worker_id)) not between 8 and 120 or p_worker_id !~ '^[A-Za-z0-9._:-]+$' then raise exception 'INVALID_DEMO_WORKER_ID' using errcode='22023'; end if;
 if p_limit is null or p_limit not between 1 and 5 or p_lease_seconds is null or p_lease_seconds not between 30 and 300 then raise exception 'INVALID_DEMO_WORKER_LEASE' using errcode='22023'; end if;
 return query with candidates as (
  select j.id from public.platform_demo_processing_jobs j
  join public.platform_demo_workspaces w on w.id=j.demo_workspace_id and w.status='ready' and w.expires_at>now() and w.legal_hold=false and w.consent_id=j.consent_id
  join public.platform_prospect_consents c on c.id=j.consent_id and c.prospect_id=j.prospect_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes
  join public.platform_demo_documents d on d.id=j.demo_document_id and d.demo_workspace_id=j.demo_workspace_id and d.consent_id=j.consent_id and d.upload_status='clean' and d.scan_status='clean'
  where j.status in ('queued','retry_wait') and j.available_at<=now() and j.attempts<j.max_attempts order by j.available_at,j.created_at for update of j skip locked limit p_limit
 ), claimed as (
  update public.platform_demo_processing_jobs j set status='leased',attempts=j.attempts+1,lease_owner=p_worker_id,lease_expires_at=now()+make_interval(secs=>p_lease_seconds),updated_at=now() from candidates c where j.id=c.id returning j.*
 ) select to_jsonb(claimed) from claimed;
end;$function$;
revoke all on function public.platform_claim_demo_processing_jobs(text,integer,integer) from public,anon,authenticated;
grant execute on function public.platform_claim_demo_processing_jobs(text,integer,integer) to service_role;

-- Add the consent snapshot to the immutable preview row inside its transaction.
create or replace function public.platform_record_demo_output_preview(p_actor_user_id uuid,p_demo_workspace_id uuid,p_demo_document_id uuid,p_processing_run_id uuid,p_output_profile_id uuid,p_output_type text,p_source_sha256_hex text,p_output_sha256_hex text,p_output_content text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_document public.platform_demo_documents%rowtype;v_run public.platform_demo_processing_runs%rowtype;v_profile public.platform_demo_output_profiles%rowtype;v_preview public.platform_demo_output_previews%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found or v_workspace.status<>'ready' or v_workspace.expires_at<=now() or v_workspace.legal_hold then raise exception 'DEMO_WORKSPACE_NOT_ACTIVE' using errcode='55000'; end if;
 if not exists(select 1 from public.platform_prospect_consents c where c.id=v_workspace.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['process','display']::text[] <@ c.permitted_scopes) then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 select * into v_document from public.platform_demo_documents where id=p_demo_document_id and demo_workspace_id=p_demo_workspace_id and consent_id=v_workspace.consent_id and upload_status='clean' and scan_status='clean' for update;
 if not found or v_document.sha256_hex<>p_source_sha256_hex then raise exception 'DEMO_DOCUMENT_SOURCE_HASH_MISMATCH' using errcode='55000'; end if;
 select * into v_run from public.platform_demo_processing_runs where id=p_processing_run_id and demo_workspace_id=p_demo_workspace_id and demo_document_id=p_demo_document_id and consent_id=v_workspace.consent_id and status='needs_review' for update;
 if not found then raise exception 'DEMO_PROCESSING_RUN_NOT_REVIEWABLE' using errcode='55000'; end if;
 select * into v_profile from public.platform_demo_output_profiles where id=p_output_profile_id and demo_workspace_id=p_demo_workspace_id and prospect_id=v_workspace.prospect_id and status='verified';
 if not found then raise exception 'VERIFIED_DEMO_OUTPUT_PROFILE_REQUIRED' using errcode='55000'; end if;
 if p_output_type not in ('csv','xml') or length(p_output_content)>10485760 or position('DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION' in p_output_content)=0 then raise exception 'INVALID_DEMO_OUTPUT_PREVIEW' using errcode='22023'; end if;
 insert into public.platform_demo_output_previews(demo_workspace_id,prospect_id,consent_id,demo_document_id,processing_run_id,output_profile_id,output_type,source_sha256_hex,output_sha256_hex,output_content,watermark,created_by)
 values(p_demo_workspace_id,v_workspace.prospect_id,v_workspace.consent_id,p_demo_document_id,p_processing_run_id,p_output_profile_id,p_output_type,p_source_sha256_hex,p_output_sha256_hex,p_output_content,'DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION',p_actor_user_id) returning * into v_preview;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'output_preview_generated',v_preview.id,jsonb_build_object('output_type',p_output_type,'output_sha256_hex',p_output_sha256_hex,'preview_only',true,'profile_version',v_profile.profile_version));
 return jsonb_build_object('id',v_preview.id,'output_type',v_preview.output_type,'output_sha256_hex',v_preview.output_sha256_hex,'created_at',v_preview.created_at,'preview_only',true);
end;$function$;
revoke all on function public.platform_record_demo_output_preview(uuid,uuid,uuid,uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.platform_record_demo_output_preview(uuid,uuid,uuid,uuid,uuid,text,text,text,text) to service_role;

revoke all on function app_private.pin_demo_document_consent() from public,anon,authenticated;
revoke all on function app_private.pin_demo_job_consent() from public,anon,authenticated;
revoke all on function app_private.pin_demo_run_consent() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_run_consent_on_completion() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_decision_consent() from public,anon,authenticated;

create or replace function public.platform_cancel_ineligible_demo_jobs(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_row record;v_count integer:=0;v_reason text;
begin
 if p_limit is null or p_limit not between 1 and 500 then raise exception 'INVALID_DEMO_CANCELLATION_LIMIT' using errcode='22023'; end if;
 for v_row in
  select j.* from public.platform_demo_processing_jobs j
  where j.status in ('queued','retry_wait') and not exists(
   select 1 from public.platform_demo_workspaces w join public.platform_prospect_consents c on c.id=j.consent_id
   join public.platform_demo_documents d on d.id=j.demo_document_id
   where w.id=j.demo_workspace_id and w.consent_id=j.consent_id and w.status not in ('closed','expired') and w.expires_at>now() and c.prospect_id=j.prospect_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes and d.consent_id=j.consent_id and d.upload_status='clean' and d.scan_status='clean'
  ) order by j.created_at for update skip locked limit p_limit
 loop
  v_reason:='DEMO_CONSENT_OR_DOCUMENT_SCOPE_NO_LONGER_VALID';
  update public.platform_demo_processing_jobs set status='cancelled',lease_owner=null,lease_expires_at=null,last_error_code=v_reason,updated_at=now() where id=v_row.id;
  update public.platform_demo_processing_runs set status='failed',error_code=v_reason,finished_at=now(),updated_at=now() where job_id=v_row.id and status in ('queued','running');
  insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata) values(v_row.demo_workspace_id,v_row.prospect_id,v_row.created_by,'processing_job_recovered',v_row.id,jsonb_build_object('status','cancelled','reason',v_reason,'actor_type','system_worker'));
  v_count:=v_count+1;
 end loop;
 return jsonb_build_object('cancelled',v_count);
end;$function$;
revoke all on function public.platform_cancel_ineligible_demo_jobs(integer) from public,anon,authenticated;
grant execute on function public.platform_cancel_ineligible_demo_jobs(integer) to service_role;

create index if not exists platform_demo_documents_consent_idx on public.platform_demo_documents(demo_workspace_id,consent_id,created_at desc);
create index if not exists platform_demo_jobs_consent_idx on public.platform_demo_processing_jobs(demo_workspace_id,consent_id,status,available_at);
create index if not exists platform_demo_runs_consent_idx on public.platform_demo_processing_runs(demo_workspace_id,consent_id,demo_document_id,created_at desc);
create index if not exists platform_demo_previews_consent_idx on public.platform_demo_output_previews(demo_workspace_id,consent_id,created_at desc);

-- A newer passing test can supersede an older blocked result while preserving the full evidence history.
create or replace function public.platform_demo_release_gate_status(p_demo_workspace_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_required text[]:=array['isolation','recovery','e2e','security','privacy','operations','backup_restore','cost','release'];v_missing text[];v_blocked text[];
begin
 if p_demo_workspace_id is null or not exists(select 1 from public.platform_demo_workspaces where id=p_demo_workspace_id) then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 with latest as (select distinct on(e.gate_code) e.gate_code,e.status from public.platform_demo_release_evidence e where e.demo_workspace_id=p_demo_workspace_id order by e.gate_code,e.recorded_at desc,e.id desc)
 select array_agg(x.g) into v_missing from unnest(v_required) as x(g) where not exists(select 1 from latest l where l.gate_code=x.g and l.status='passed');
 with latest as (select distinct on(e.gate_code) e.gate_code,e.status from public.platform_demo_release_evidence e where e.demo_workspace_id=p_demo_workspace_id order by e.gate_code,e.recorded_at desc,e.id desc)
 select array_agg(x.g) into v_blocked from unnest(v_required) as x(g) where exists(select 1 from latest l where l.gate_code=x.g and l.status='blocked');
 return jsonb_build_object('release_ready',coalesce(array_length(v_missing,1),0)=0 and coalesce(array_length(v_blocked,1),0)=0,'missing_gates',coalesce(to_jsonb(v_missing),'[]'::jsonb),'blocked_gates',coalesce(to_jsonb(v_blocked),'[]'::jsonb),'worker_activation_authorized',false,'live_asycuda_submission_authorized',false,'note','Latest evidence must pass each gate. Older evidence remains append-only history; no worker is activated by this check.');
end;$function$;
revoke all on function public.platform_demo_release_gate_status(uuid) from public,anon,authenticated;
grant execute on function public.platform_demo_release_gate_status(uuid) to service_role;

create or replace function public.platform_set_demo_legal_hold(p_actor_user_id uuid,p_demo_workspace_id uuid,p_enabled boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 3 and 1000 then raise exception 'DEMO_LEGAL_HOLD_REASON_REQUIRED' using errcode='22023'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 update public.platform_demo_workspaces set legal_hold=p_enabled,updated_at=now() where id=p_demo_workspace_id returning * into v_workspace;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata) values(v_workspace.id,v_workspace.prospect_id,p_actor_user_id,'legal_hold_set',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason),'status',v_workspace.status));
 return jsonb_build_object('workspace_id',v_workspace.id,'status',v_workspace.status,'legal_hold',v_workspace.legal_hold);
end;$function$;
revoke all on function public.platform_set_demo_legal_hold(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.platform_set_demo_legal_hold(uuid,uuid,boolean,text) to service_role;

alter table public.platform_demo_workspace_events drop constraint if exists platform_demo_workspace_events_event_type_check;
alter table public.platform_demo_workspace_events add constraint platform_demo_workspace_events_event_type_check check(event_type in (
 'documents_listed','preview_url_issued','processing_job_requested','review_opened','report_generated','workspace_activated','workspace_paused','workspace_closed','retention_action','processing_job_completed','processing_job_failed','field_decision_recorded',
 'lifecycle_pause','lifecycle_resume','lifecycle_close','lifecycle_expire','prospect_converted','output_preview_generated','output_profile_verified','retention_scheduled','demo_report_generated','output_preview_downloaded','release_evidence_recorded','processing_job_recovered','upload_reconciled','quota_policy_updated','legal_hold_set'
));

-- Demo ownership, original-object identity and consent snapshots are immutable after creation.
create or replace function app_private.enforce_demo_document_identity_immutability()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if old.demo_workspace_id is distinct from new.demo_workspace_id or old.prospect_id is distinct from new.prospect_id or old.consent_id is distinct from new.consent_id or old.storage_key is distinct from new.storage_key or old.sha256_hex is distinct from new.sha256_hex or old.byte_size is distinct from new.byte_size or old.detected_media_type is distinct from new.detected_media_type then raise exception 'DEMO_DOCUMENT_IDENTITY_IMMUTABLE' using errcode='55000'; end if;
 return new;
end;$function$;
create trigger platform_demo_document_identity_immutable before update on public.platform_demo_documents for each row execute function app_private.enforce_demo_document_identity_immutability();

create or replace function app_private.enforce_demo_job_identity_immutability()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if old.demo_workspace_id is distinct from new.demo_workspace_id or old.prospect_id is distinct from new.prospect_id or old.consent_id is distinct from new.consent_id or old.demo_document_id is distinct from new.demo_document_id or old.idempotency_key is distinct from new.idempotency_key then raise exception 'DEMO_JOB_IDENTITY_IMMUTABLE' using errcode='55000'; end if;
 return new;
end;$function$;
create trigger platform_demo_job_identity_immutable before update on public.platform_demo_processing_jobs for each row execute function app_private.enforce_demo_job_identity_immutability();

create or replace function app_private.enforce_demo_run_identity_immutability()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 if old.job_id is distinct from new.job_id or old.demo_workspace_id is distinct from new.demo_workspace_id or old.prospect_id is distinct from new.prospect_id or old.consent_id is distinct from new.consent_id or old.demo_document_id is distinct from new.demo_document_id or old.source_sha256_hex is distinct from new.source_sha256_hex or old.processing_profile_version is distinct from new.processing_profile_version then raise exception 'DEMO_RUN_IDENTITY_IMMUTABLE' using errcode='55000'; end if;
 return new;
end;$function$;
create trigger platform_demo_run_identity_immutable before update on public.platform_demo_processing_runs for each row execute function app_private.enforce_demo_run_identity_immutability();

revoke all on function app_private.enforce_demo_document_identity_immutability() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_job_identity_immutability() from public,anon,authenticated;
revoke all on function app_private.enforce_demo_run_identity_immutability() from public,anon,authenticated;
