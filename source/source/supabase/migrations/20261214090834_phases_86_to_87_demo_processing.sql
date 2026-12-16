-- Phases 86-87: demo-scoped durable jobs and reuse of the production extraction pipeline.
-- Demo rows deliberately have no tenant_id and never enter production shipment tables.
create table if not exists public.platform_demo_processing_jobs (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 demo_document_id uuid not null references public.platform_demo_documents(id) on delete restrict,
 idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
 status text not null default 'queued' check (status in ('queued','leased','retry_wait','succeeded','dead_letter','cancelled')),
 attempts integer not null default 0 check (attempts between 0 and 5),
 max_attempts integer not null default 3 check (max_attempts between 1 and 5),
 available_at timestamptz not null default now(),
 lease_owner text,
 lease_expires_at timestamptz,
 last_error_code text,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(demo_workspace_id,idempotency_key),
 constraint demo_job_lease_consistency check ((status='leased' and lease_owner is not null and lease_expires_at is not null) or (status<>'leased' and lease_owner is null and lease_expires_at is null))
);
create index if not exists platform_demo_processing_jobs_claim_idx on public.platform_demo_processing_jobs(status,available_at,created_at) where status in ('queued','retry_wait');
create index if not exists platform_demo_processing_jobs_workspace_idx on public.platform_demo_processing_jobs(demo_workspace_id,created_at desc);

create table if not exists public.platform_demo_processing_runs (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null unique references public.platform_demo_processing_jobs(id) on delete restrict,
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 demo_document_id uuid not null references public.platform_demo_documents(id) on delete restrict,
 source_sha256_hex text not null check (source_sha256_hex ~ '^[a-f0-9]{64}$'),
 processing_profile_version text not null,
 status text not null default 'queued' check (status in ('queued','running','needs_review','succeeded','failed')),
 document_type text,
 classification_confidence numeric(6,5) check (classification_confidence is null or classification_confidence between 0 and 1),
 language_status text,
 raw_text_sha256_hex text check (raw_text_sha256_hex is null or raw_text_sha256_hex ~ '^[a-f0-9]{64}$'),
 ocr_engine text,
 ocr_engine_version text,
 extraction_payload jsonb check (extraction_payload is null or jsonb_typeof(extraction_payload)='object'),
 error_code text,
 started_at timestamptz,
 finished_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists platform_demo_processing_runs_workspace_idx on public.platform_demo_processing_runs(demo_workspace_id,created_at desc);

alter table public.platform_demo_processing_jobs enable row level security;
alter table public.platform_demo_processing_runs enable row level security;
revoke all on public.platform_demo_processing_jobs,public.platform_demo_processing_runs from anon,authenticated;
grant select,insert,update on public.platform_demo_processing_jobs to service_role;
grant select,insert,update on public.platform_demo_processing_runs to service_role;

create or replace function public.platform_request_demo_processing(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_demo_document_id uuid,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_consent public.platform_prospect_consents%rowtype;v_document public.platform_demo_documents%rowtype;v_job public.platform_demo_processing_jobs%rowtype;v_run public.platform_demo_processing_runs%rowtype;v_job_id uuid:=gen_random_uuid();v_run_id uuid:=gen_random_uuid();
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status<>'ready' or v_workspace.expires_at<=now() or v_workspace.legal_hold then raise exception 'DEMO_WORKSPACE_NOT_READY' using errcode='55000'; end if;
 select * into v_consent from public.platform_prospect_consents where id=v_workspace.consent_id and prospect_id=v_workspace.prospect_id and status='active' and (expires_at is null or expires_at>now()) for update;
 if not found then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 if not (array['receive','store','process','display','retain']::text[] <@ v_consent.permitted_scopes) then raise exception 'PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING' using errcode='55000'; end if;
 select * into v_document from public.platform_demo_documents where id=p_demo_document_id and demo_workspace_id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_DOCUMENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_document.upload_status<>'clean' or v_document.scan_status<>'clean' then raise exception 'DEMO_DOCUMENT_NOT_CLEAN' using errcode='55000'; end if;
 if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then raise exception 'INVALID_DEMO_PROCESSING_IDEMPOTENCY_KEY' using errcode='22023'; end if;
 select * into v_job from public.platform_demo_processing_jobs where demo_workspace_id=p_demo_workspace_id and idempotency_key=p_idempotency_key;
 if found then if v_job.demo_document_id<>p_demo_document_id then raise exception 'DEMO_PROCESSING_IDEMPOTENCY_CONFLICT' using errcode='23505';end if;select * into v_run from public.platform_demo_processing_runs where job_id=v_job.id;return jsonb_build_object('replayed',true,'job',to_jsonb(v_job),'run',to_jsonb(v_run));end if;
 insert into public.platform_demo_processing_jobs(id,demo_workspace_id,prospect_id,demo_document_id,idempotency_key,created_by)
 values(v_job_id,p_demo_workspace_id,v_workspace.prospect_id,p_demo_document_id,p_idempotency_key,p_actor_user_id) returning * into v_job;
 insert into public.platform_demo_processing_runs(id,job_id,demo_workspace_id,prospect_id,demo_document_id,source_sha256_hex,processing_profile_version)
 values(v_run_id,v_job_id,p_demo_workspace_id,v_workspace.prospect_id,p_demo_document_id,v_document.sha256_hex,v_workspace.processing_profile_version) returning * into v_run;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata)
 values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'processing_job_requested',v_job_id,jsonb_build_object('document_id',p_demo_document_id,'run_id',v_run_id));
 return jsonb_build_object('replayed',false,'job',to_jsonb(v_job),'run',to_jsonb(v_run));
end;
$function$;

create or replace function public.platform_claim_demo_processing_jobs(p_worker_id text,p_limit integer default 1,p_lease_seconds integer default 120)
returns setof jsonb language plpgsql security definer set search_path='' as $function$
begin
 if p_worker_id is null or length(btrim(p_worker_id)) not between 8 and 120 or p_worker_id !~ '^[A-Za-z0-9._:-]+$' then raise exception 'INVALID_DEMO_WORKER_ID' using errcode='22023'; end if;
 if p_limit is null or p_limit not between 1 and 5 or p_lease_seconds is null or p_lease_seconds not between 30 and 300 then raise exception 'INVALID_DEMO_WORKER_LEASE' using errcode='22023'; end if;
 return query
 with candidates as (
  select j.id from public.platform_demo_processing_jobs j
  join public.platform_demo_workspaces w on w.id=j.demo_workspace_id and w.status='ready' and not w.legal_hold and w.expires_at>now()
  join public.platform_prospect_consents c on c.id=w.consent_id and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes
  join public.platform_demo_documents d on d.id=j.demo_document_id and d.upload_status='clean' and d.scan_status='clean'
  where j.status in ('queued','retry_wait') and j.available_at<=now() and j.attempts<j.max_attempts
  order by j.available_at,j.created_at for update of j skip locked limit p_limit
 ), claimed as (
  update public.platform_demo_processing_jobs j set status='leased',attempts=j.attempts+1,lease_owner=p_worker_id,lease_expires_at=now()+make_interval(secs=>p_lease_seconds),updated_at=now()
  from candidates c where j.id=c.id returning j.*
 ) select to_jsonb(claimed) from claimed;
end;
$function$;

create or replace function public.platform_heartbeat_demo_processing_job(p_job_id uuid,p_worker_id text,p_lease_seconds integer default 120)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v_count integer;
begin
 if p_lease_seconds not between 30 and 300 then raise exception 'INVALID_DEMO_WORKER_LEASE' using errcode='22023'; end if;
 update public.platform_demo_processing_jobs set lease_expires_at=now()+make_interval(secs=>p_lease_seconds),updated_at=now()
 where id=p_job_id and status='leased' and lease_owner=p_worker_id and lease_expires_at>now()
 and exists(select 1 from public.platform_demo_processing_jobs j join public.platform_demo_workspaces w on w.id=j.demo_workspace_id where j.id=p_job_id and w.status='ready' and not w.legal_hold and w.expires_at>now());get diagnostics v_count=row_count;return v_count=1;
end;
$function$;

create or replace function public.platform_start_demo_processing_job(p_job_id uuid,p_worker_id text)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v_job public.platform_demo_processing_jobs%rowtype;v_count integer;
begin
 select * into v_job from public.platform_demo_processing_jobs where id=p_job_id for update;
 if not found or v_job.status<>'leased' or v_job.lease_owner<>p_worker_id or v_job.lease_expires_at<=now() then return false; end if;
 if not exists(select 1 from public.platform_demo_workspaces w where w.id=v_job.demo_workspace_id and w.status='ready' and not w.legal_hold and w.expires_at>now()) then return false; end if;
 update public.platform_demo_processing_runs set status='running',started_at=coalesce(started_at,now()),updated_at=now() where job_id=p_job_id and status='queued';
 get diagnostics v_count=row_count;return v_count=1;
end;
$function$;

create or replace function public.platform_complete_demo_processing_job(
 p_job_id uuid,p_worker_id text,p_document_type text,p_classification_confidence numeric,
 p_language_status text,p_raw_text_sha256_hex text,p_ocr_engine text,p_ocr_engine_version text,
 p_extraction_payload jsonb,p_run_status text,p_error_code text default null
) returns boolean language plpgsql security definer set search_path='' as $function$
declare v_job public.platform_demo_processing_jobs%rowtype;v_run public.platform_demo_processing_runs%rowtype;
begin
 select * into v_job from public.platform_demo_processing_jobs where id=p_job_id for update;
 if not found or v_job.status<>'leased' or v_job.lease_owner<>p_worker_id or v_job.lease_expires_at<=now() then return false; end if;
 select * into v_run from public.platform_demo_processing_runs where job_id=p_job_id for update;
 if not found or not exists(select 1 from public.platform_demo_workspaces w join public.platform_prospect_consents c on c.id=w.consent_id join public.platform_demo_documents d on d.id=v_job.demo_document_id where w.id=v_job.demo_workspace_id and w.status='ready' and not w.legal_hold and w.expires_at>now() and c.status='active' and (c.expires_at is null or c.expires_at>now()) and array['receive','store','process','display','retain']::text[] <@ c.permitted_scopes and d.upload_status='clean' and d.scan_status='clean' and d.sha256_hex=v_run.source_sha256_hex) then raise exception 'DEMO_PROCESSING_SCOPE_REVOKED' using errcode='55000'; end if;
 if p_run_status not in ('needs_review','succeeded','failed') then raise exception 'INVALID_DEMO_RUN_STATUS' using errcode='22023'; end if;
 update public.platform_demo_processing_runs set status=p_run_status,document_type=p_document_type,classification_confidence=p_classification_confidence,
  language_status=p_language_status,raw_text_sha256_hex=p_raw_text_sha256_hex,ocr_engine=p_ocr_engine,ocr_engine_version=p_ocr_engine_version,
  extraction_payload=p_extraction_payload,error_code=p_error_code,finished_at=now(),updated_at=now() where job_id=p_job.id and status in ('queued','running');
 if not found then raise exception 'DEMO_PROCESSING_RUN_STATE_CONFLICT' using errcode='55000'; end if;
 update public.platform_demo_processing_jobs set status=case when p_run_status='failed' then 'dead_letter' else 'succeeded' end,lease_owner=null,lease_expires_at=null,last_error_code=p_error_code,updated_at=now() where id=p_job.id;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata)
 values(v_job.demo_workspace_id,v_job.prospect_id,(select created_by from public.platform_demo_processing_jobs where id=v_job.id),'processing_job_completed',v_job.id,jsonb_build_object('run_status',p_run_status,'document_type',p_document_type,'error_code',p_error_code,'worker_id',p_worker_id));
 return true;
end;
$function$;

create or replace function public.platform_fail_demo_processing_job(p_job_id uuid,p_worker_id text,p_error_code text,p_retry_delay_seconds integer default 60)
returns text language plpgsql security definer set search_path='' as $function$
declare v_job public.platform_demo_processing_jobs%rowtype;v_status text;
begin
 if p_retry_delay_seconds is null or p_retry_delay_seconds not between 5 and 3600 then raise exception 'INVALID_DEMO_RETRY_DELAY' using errcode='22023'; end if;
 select * into v_job from public.platform_demo_processing_jobs where id=p_job_id for update;
 if not found or v_job.status<>'leased' or v_job.lease_owner<>p_worker_id or v_job.lease_expires_at<=now() then raise exception 'DEMO_JOB_LEASE_LOST' using errcode='55000'; end if;
 v_status:=case when v_job.attempts>=v_job.max_attempts then 'dead_letter' else 'retry_wait' end;
 update public.platform_demo_processing_jobs set status=v_status,available_at=case when v_status='retry_wait' then now()+make_interval(secs=>p_retry_delay_seconds) else available_at end,
  lease_owner=null,lease_expires_at=null,last_error_code=left(regexp_replace(coalesce(p_error_code,'DEMO_PROCESSING_FAILED'),'[^A-Z0-9_]','','g'),80),updated_at=now() where id=p_job_id;
 update public.platform_demo_processing_runs set status=case when v_status='retry_wait' then 'queued' else 'failed' end,error_code=case when v_status='retry_wait' then null else left(regexp_replace(coalesce(p_error_code,'DEMO_PROCESSING_FAILED'),'[^A-Z0-9_]','','g'),80) end,finished_at=case when v_status='retry_wait' then null else now() end,updated_at=now() where job_id=p_job_id and status in ('queued','running');
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata)
 values(v_job.demo_workspace_id,v_job.prospect_id,v_job.created_by,'processing_job_failed',v_job.id,jsonb_build_object('error_code',left(regexp_replace(coalesce(p_error_code,'DEMO_PROCESSING_FAILED'),'[^A-Z0-9_]','','g'),80),'result_status',v_status,'worker_id',p_worker_id));
 return v_status;
end;
$function$;

revoke all on function public.platform_request_demo_processing(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.platform_claim_demo_processing_jobs(text,integer,integer) from public,anon,authenticated;
revoke all on function public.platform_heartbeat_demo_processing_job(uuid,text,integer) from public,anon,authenticated;
revoke all on function public.platform_start_demo_processing_job(uuid,text) from public,anon,authenticated;
revoke all on function public.platform_complete_demo_processing_job(uuid,text,text,numeric,text,text,text,text,jsonb,text,text) from public,anon,authenticated;
revoke all on function public.platform_fail_demo_processing_job(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.platform_request_demo_processing(uuid,uuid,uuid,text) to service_role;
grant execute on function public.platform_claim_demo_processing_jobs(text,integer,integer) to service_role;
grant execute on function public.platform_heartbeat_demo_processing_job(uuid,text,integer) to service_role;
grant execute on function public.platform_start_demo_processing_job(uuid,text) to service_role;
grant execute on function public.platform_complete_demo_processing_job(uuid,text,text,numeric,text,text,text,text,jsonb,text,text) to service_role;
grant execute on function public.platform_fail_demo_processing_job(uuid,text,text,integer) to service_role;
