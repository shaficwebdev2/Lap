-- Phase 47: platform-admin collection of client output-format samples.
-- Raw files stay in the private format-samples bucket; this grants no tenant
-- membership and creates no shipment/document access.
create or replace function public.platform_create_format_onboarding_session(
 p_tenant_id uuid,p_actor_user_id uuid,p_label text,p_change_reason text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_session public.format_onboarding_sessions%rowtype;
begin
 perform 1 from public.tenants where id=p_tenant_id and status='active' for update;
 if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000';end if;
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_label is null or length(trim(p_label)) not between 1 and 160 then raise exception 'FORMAT_ONBOARDING_LABEL_INVALID' using errcode='22023';end if;
 if p_change_reason is not null and length(trim(p_change_reason)) not between 1 and 500 then raise exception 'FORMAT_ONBOARDING_REASON_INVALID' using errcode='22023';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 insert into public.format_onboarding_sessions(tenant_id,label,change_reason,status,created_by)
 values(p_tenant_id,trim(p_label),nullif(trim(coalesce(p_change_reason,'')),''),'collecting_samples',p_actor_user_id) returning * into v_session;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.format_onboarding_session_created','format_onboarding_session',v_session.id,trim(p_reason),jsonb_build_object('label',v_session.label));
 return jsonb_build_object('id',v_session.id,'tenant_id',v_session.tenant_id,'label',v_session.label,'change_reason',v_session.change_reason,'status',v_session.status,'created_by',v_session.created_by,'created_at',v_session.created_at,'updated_at',v_session.updated_at);
end;$function$;

create or replace function public.platform_register_format_onboarding_sample(
 p_tenant_id uuid,p_actor_user_id uuid,p_session_id uuid,p_sample_id uuid,p_original_filename text,p_extension text,
 p_format text,p_detected_media_type text,p_declared_media_type text,p_byte_size bigint,p_sha256_hex text,
 p_storage_object_key text,p_processing_strategy text,p_content_safety text,p_scan_status text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_session public.format_onboarding_sessions%rowtype;v_sample public.format_onboarding_samples%rowtype;v_existing public.format_onboarding_samples%rowtype;
begin
 perform 1 from public.tenants where id=p_tenant_id and status='active' for update;
 if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000';end if;
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 select * into v_session from public.format_onboarding_sessions where id=p_session_id and tenant_id=p_tenant_id for update;
 if not found or v_session.status not in ('collecting_samples','analysis_failed') then raise exception 'FORMAT_ONBOARDING_SESSION_NOT_ACCEPTING_SAMPLES' using errcode='55000';end if;
 select * into v_existing from public.format_onboarding_samples where tenant_id=p_tenant_id and session_id=p_session_id and sha256_hex=p_sha256_hex;
 if found then return jsonb_build_object('duplicate',true,'sample',jsonb_build_object('id',v_existing.id,'tenant_id',v_existing.tenant_id,'session_id',v_existing.session_id,'original_filename',v_existing.original_filename,'format',v_existing.format,'byte_size',v_existing.byte_size,'sha256_hex',v_existing.sha256_hex,'processing_strategy',v_existing.processing_strategy,'content_safety',v_existing.content_safety,'scan_status',v_existing.scan_status,'created_at',v_existing.created_at));end if;
 if p_sample_id is null or p_original_filename is null or length(p_original_filename) not between 1 and 240
  or p_extension is null or p_extension !~ '^\.[a-z0-9]{1,12}$'
  or p_format is null or p_format not in ('csv','xlsx','xml','xsd','pdf','image','docx','text')
  or p_detected_media_type is null or p_byte_size is null or p_byte_size not between 1 and 52428800
  or p_sha256_hex is null or p_sha256_hex !~ '^[a-f0-9]{64}$'
  or p_storage_object_key is null or p_storage_object_key !~ ('^'||p_tenant_id::text||'/format-onboarding/'||p_sample_id::text||'/'||p_sha256_hex||p_extension||'$')
  or p_processing_strategy is null or p_processing_strategy not in ('structural','text_then_ocr','ocr')
  or p_content_safety is null or p_content_safety not in ('basic_content_checks_passed','quarantined_pending_archive_inspection')
  or p_scan_status is null or p_scan_status not in ('pending','quarantined','clean','rejected') then raise exception 'FORMAT_SAMPLE_METADATA_INVALID' using errcode='22023';end if;
 if not exists(select 1 from storage.objects where bucket_id='format-samples' and name=p_storage_object_key) then raise exception 'FORMAT_SAMPLE_OBJECT_NOT_FOUND' using errcode='P0002';end if;
 insert into public.format_onboarding_samples(id,tenant_id,session_id,original_filename,extension,format,detected_media_type,declared_media_type,byte_size,sha256_hex,storage_bucket,storage_object_key,processing_strategy,content_safety,scan_status,uploaded_by)
 values(p_sample_id,p_tenant_id,p_session_id,p_original_filename,p_extension,p_format,p_detected_media_type,p_declared_media_type,p_byte_size,p_sha256_hex,'format-samples',p_storage_object_key,p_processing_strategy,p_content_safety,p_scan_status,p_actor_user_id)
 returning * into v_sample;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.format_onboarding_sample_uploaded','format_onboarding_sample',v_sample.id,trim(p_reason),
  jsonb_build_object('session_id',p_session_id,'format',p_format,'byte_size',p_byte_size,'sha256',p_sha256_hex,'scan_status',p_scan_status));
 return jsonb_build_object('duplicate',false,'sample',jsonb_build_object('id',v_sample.id,'tenant_id',v_sample.tenant_id,'session_id',v_sample.session_id,'original_filename',v_sample.original_filename,
  'format',v_sample.format,'byte_size',v_sample.byte_size,'sha256_hex',v_sample.sha256_hex,'processing_strategy',v_sample.processing_strategy,
  'content_safety',v_sample.content_safety,'scan_status',v_sample.scan_status,'created_at',v_sample.created_at));
end;$function$;

revoke all on function public.platform_create_format_onboarding_session(uuid,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.platform_register_format_onboarding_sample(uuid,uuid,uuid,uuid,text,text,text,text,text,bigint,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.platform_create_format_onboarding_session(uuid,uuid,text,text,text) to service_role;
grant execute on function public.platform_register_format_onboarding_sample(uuid,uuid,uuid,uuid,text,text,text,text,text,bigint,text,text,text,text,text,text) to service_role;
