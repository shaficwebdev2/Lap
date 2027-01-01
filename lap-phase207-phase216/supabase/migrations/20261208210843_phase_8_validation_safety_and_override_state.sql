-- Phase 8 hardening: never publish a profile without required-field rules, and
-- return a shipment to approval readiness only after its final blocker is overridden.
create or replace function public.review_save_validation_profile(
 p_tenant_id uuid,p_actor_user_id uuid,p_profile_id uuid,p_name text,p_rules jsonb,p_publish boolean
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_profile public.tenant_validation_profiles%rowtype; v_version integer; v_rule jsonb; v_idx integer:=0;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'validation.manage_profile') then raise exception 'VALIDATION_PROFILE_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if p_name is null or length(trim(p_name)) not between 1 and 120 then raise exception 'INVALID_VALIDATION_PROFILE_NAME' using errcode='22023'; end if;
 if jsonb_typeof(p_rules) is distinct from 'array' then raise exception 'INVALID_VALIDATION_RULES' using errcode='22023'; end if;
 if jsonb_array_length(p_rules)>500 then raise exception 'INVALID_VALIDATION_RULES' using errcode='22023'; end if;
 for v_rule in select value from jsonb_array_elements(p_rules) loop
  v_idx:=v_idx+1;
  if jsonb_typeof(v_rule) is distinct from 'object' or coalesce(v_rule->>'field_name','') !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,7}$' or coalesce(v_rule->>'rule_code','') not in ('required','pattern','enum','number_min','number_max','integer','date_iso','non_empty_array','weight_positive','package_count_positive') or coalesce(v_rule->>'severity','blocker') not in ('info','warning','blocker') or (v_rule ? 'enabled' and jsonb_typeof(v_rule->'enabled')<>'boolean') or (v_rule ? 'params' and jsonb_typeof(v_rule->'params')<>'object') then raise exception 'INVALID_VALIDATION_RULE_AT_INDEX_%',v_idx using errcode='22023'; end if;
  if v_rule->>'rule_code'='pattern' and (length(coalesce(v_rule->'params'->>'pattern',''))>128 or coalesce(v_rule->'params'->>'pattern','') ~ '[()|\\]' or coalesce(v_rule->'params'->>'pattern','') ~ '\.\*') then raise exception 'INVALID_VALIDATION_PATTERN' using errcode='22023'; end if;
  if v_rule->>'rule_code'='enum' then if jsonb_typeof(v_rule->'params'->'values') is distinct from 'array' then raise exception 'INVALID_VALIDATION_ENUM' using errcode='22023'; end if; if jsonb_array_length(v_rule->'params'->'values') not between 1 and 100 then raise exception 'INVALID_VALIDATION_ENUM' using errcode='22023'; end if; end if;
  if v_rule->>'rule_code' in ('number_min','number_max') and coalesce(v_rule->'params'->>'value','') !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'INVALID_VALIDATION_NUMBER_PARAMETER' using errcode='22023'; end if;
 end loop;
 if p_publish and not exists(select 1 from jsonb_array_elements(p_rules) as r(value) where r.value->>'rule_code'='required' and coalesce(r.value->>'enabled','true')='true') then raise exception 'VALIDATION_PROFILE_REQUIRES_REQUIRED_RULE' using errcode='22023'; end if;
 if p_profile_id is null then select coalesce(max(version),0)+1 into v_version from public.tenant_validation_profiles where tenant_id=p_tenant_id; insert into public.tenant_validation_profiles(tenant_id,name,version,rules,is_active,is_published,created_by,updated_by) values(p_tenant_id,trim(p_name),v_version,p_rules,false,false,p_actor_user_id,p_actor_user_id) returning * into v_profile;
 else select * into v_profile from public.tenant_validation_profiles where id=p_profile_id and tenant_id=p_tenant_id for update; if not found then raise exception 'VALIDATION_PROFILE_NOT_FOUND' using errcode='P0002'; end if; v_version:=v_profile.version+1; update public.tenant_validation_profiles set name=trim(p_name),version=v_version,rules=p_rules,is_published=false,is_active=false,updated_by=p_actor_user_id,updated_at=now() where id=p_profile_id and tenant_id=p_tenant_id returning * into v_profile; end if;
 if p_publish then update public.tenant_validation_profiles set is_active=false where tenant_id=p_tenant_id and id<>v_profile.id and is_active=true; update public.tenant_validation_profiles set is_active=true,is_published=true,updated_at=now() where id=v_profile.id and tenant_id=p_tenant_id returning * into v_profile; end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','validation.profile_saved','validation_profile',v_profile.id,jsonb_build_object('version',v_profile.version,'rule_count',jsonb_array_length(v_profile.rules),'published',v_profile.is_published));
 return jsonb_build_object('id',v_profile.id,'name',v_profile.name,'version',v_profile.version,'rules',v_profile.rules,'is_active',v_profile.is_active,'is_published',v_profile.is_published);
end;$function$;

create or replace function public.review_override_validation_blocker(p_tenant_id uuid,p_issue_id uuid,p_actor_user_id uuid,p_reason text) returns boolean language plpgsql security definer set search_path='' as $function$
declare v_issue public.validation_issues%rowtype; v_shipment_id uuid; v_current_revision integer; v_issue_revision integer; v_state text;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'validation.override_blocker') then raise exception 'VALIDATION_OVERRIDE_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if p_reason is null or length(trim(p_reason)) not between 1 and 2000 then raise exception 'OVERRIDE_REASON_REQUIRED' using errcode='22023'; end if;
 select vi.* into v_issue from public.validation_issues vi join public.validation_runs vr on vr.id=vi.validation_run_id and vr.tenant_id=vi.tenant_id where vi.id=p_issue_id and vi.tenant_id=p_tenant_id and vi.severity='blocker' and vi.resolved_at is null for update of vi;
 if not found then raise exception 'OPEN_BLOCKER_NOT_FOUND' using errcode='P0002'; end if;
 select vr.shipment_id,vr.revision_number,s.current_revision,s.state into v_shipment_id,v_issue_revision,v_current_revision,v_state from public.validation_runs vr join public.shipments s on s.id=vr.shipment_id and s.tenant_id=vr.tenant_id where vr.id=v_issue.validation_run_id and vr.tenant_id=p_tenant_id for update of s;
 if v_issue_revision is distinct from v_current_revision then raise exception 'BLOCKER_NOT_FOR_CURRENT_REVISION' using errcode='55000'; end if;
 update public.validation_issues set resolved_at=now() where id=p_issue_id and tenant_id=p_tenant_id and resolved_at is null;
 if v_state in ('needs_review','exception') and not exists(select 1 from public.validation_issues vi where vi.tenant_id=p_tenant_id and vi.validation_run_id=v_issue.validation_run_id and vi.severity='blocker' and vi.resolved_at is null) and not exists(select 1 from public.conflicts c where c.tenant_id=p_tenant_id and c.shipment_id=v_shipment_id and c.severity='blocker' and c.status='open') then
  update public.shipments set state='ready_for_approval',updated_at=now() where id=v_shipment_id and tenant_id=p_tenant_id and current_revision=v_current_revision;
 end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata) values(p_tenant_id,p_actor_user_id,'user','validation.blocker_overridden','validation_issue',p_issue_id,trim(p_reason),jsonb_build_object('shipment_id',v_shipment_id,'validation_run_id',v_issue.validation_run_id,'issue_code',v_issue.code,'field_name',v_issue.field_name));
 return true;
end;$function$;
revoke all on function public.review_save_validation_profile(uuid,uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
revoke all on function public.review_override_validation_blocker(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_save_validation_profile(uuid,uuid,uuid,text,jsonb,boolean) to service_role;
grant execute on function public.review_override_validation_blocker(uuid,uuid,uuid,text) to service_role;
