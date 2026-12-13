-- Phase 48: persist deterministic structural analysis separately from any field mapping.
alter table public.format_onboarding_samples
 add column if not exists analysis_status text not null default 'not_started'
   check (analysis_status in ('not_started','analysis_ready','manual_review_required','analysis_failed')),
 add column if not exists analysis_result jsonb,
 add column if not exists analyzed_at timestamptz,
 add column if not exists analysis_version text;

create or replace function public.platform_save_format_sample_analysis(
 p_tenant_id uuid,p_session_id uuid,p_sample_id uuid,p_actor_user_id uuid,
 p_analysis_status text,p_analysis_result jsonb,p_analysis_version text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_sample public.format_onboarding_samples%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 if p_analysis_status not in ('analysis_ready','manual_review_required','analysis_failed') or p_analysis_result is null or pg_column_size(p_analysis_result)>65536 or p_analysis_version is null or length(p_analysis_version)>40 then raise exception 'FORMAT_SAMPLE_ANALYSIS_INVALID' using errcode='22023';end if;
 select * into v_sample from public.format_onboarding_samples where tenant_id=p_tenant_id and session_id=p_session_id and id=p_sample_id for update;
 if not found then raise exception 'FORMAT_SAMPLE_NOT_FOUND' using errcode='P0002';end if;
 update public.format_onboarding_samples set analysis_status=p_analysis_status,analysis_result=p_analysis_result,analysis_version=p_analysis_version,analyzed_at=now() where id=p_sample_id returning * into v_sample;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.format_sample_structural_analysis_saved','format_onboarding_sample',p_sample_id,trim(p_reason),jsonb_build_object('session_id',p_session_id,'analysis_status',p_analysis_status,'analysis_version',p_analysis_version));
 return jsonb_build_object('sample_id',v_sample.id,'analysis_status',v_sample.analysis_status,'analyzed_at',v_sample.analyzed_at,'analysis_version',v_sample.analysis_version);
end;$function$;
revoke all on function public.platform_save_format_sample_analysis(uuid,uuid,uuid,uuid,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.platform_save_format_sample_analysis(uuid,uuid,uuid,uuid,text,jsonb,text,text) to service_role;
