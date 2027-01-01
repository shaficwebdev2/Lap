begin;

-- Repair the deployed demo database functions without changing existing migration history.
-- The conversion guard intentionally preserves the deployed rule that transfer flags
-- cannot be used until a separate, complete transfer workflow exists.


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
  extraction_payload=p_extraction_payload,error_code=p_error_code,finished_at=now(),updated_at=now() where job_id=p_job_id and status in ('queued','running');
 if not found then raise exception 'DEMO_PROCESSING_RUN_STATE_CONFLICT' using errcode='55000'; end if;
 update public.platform_demo_processing_jobs set status=case when p_run_status='failed' then 'dead_letter' else 'succeeded' end,lease_owner=null,lease_expires_at=null,last_error_code=p_error_code,updated_at=now() where id=p_job_id;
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

commit;
