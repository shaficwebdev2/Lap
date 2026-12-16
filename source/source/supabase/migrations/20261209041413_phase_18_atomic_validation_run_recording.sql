insert into public.permissions(code,description)
values('validation.run','Run the active tenant validation profile against a shipment revision')
on conflict(code) do nothing;

insert into public.role_permissions(role_id,permission_code)
select id,'validation.run' from public.roles
where scope='tenant' and code in ('company_admin','operations_manager','document_officer','reviewer_approver')
on conflict do nothing;

create or replace function public.review_record_validation_run(
 p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_revision_number integer,p_revision_hash text,
 p_profile_id uuid,p_profile_version integer,p_status text,p_summary jsonb,p_issues jsonb
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 v_shipment public.shipments%rowtype;
 v_profile public.tenant_validation_profiles%rowtype;
 v_run_id uuid;
 v_issue jsonb;
 v_count integer:=0;
 v_blockers integer:=0;
 v_warnings integer:=0;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'validation.run') then
  raise exception 'VALIDATION_RUN_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_revision_number is null or p_revision_number<1 or p_revision_hash is null or p_revision_hash !~ '^[a-f0-9]{64}$'
    or p_profile_id is null or p_profile_version is null or p_profile_version<1
    or p_status not in ('passed','blocked','warning','needs_review')
    or jsonb_typeof(p_summary) is distinct from 'object'
    or jsonb_typeof(p_issues) is distinct from 'array' or jsonb_array_length(p_issues)>500 then
  raise exception 'INVALID_VALIDATION_RUN_PAYLOAD' using errcode='22023';
 end if;
 select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_shipment.current_revision<>p_revision_number then raise exception 'SHIPMENT_REVISION_CONFLICT' using errcode='40001'; end if;
 if not exists(select 1 from public.shipment_revisions sr where sr.tenant_id=p_tenant_id and sr.shipment_id=p_shipment_id and sr.revision_number=p_revision_number and sr.revision_hash=p_revision_hash) then
  raise exception 'SHIPMENT_REVISION_HASH_MISMATCH' using errcode='40001';
 end if;
 select * into v_profile from public.tenant_validation_profiles where id=p_profile_id and tenant_id=p_tenant_id and is_active=true and is_published=true for share;
 if not found or v_profile.version<>p_profile_version then raise exception 'ACTIVE_VALIDATION_PROFILE_CHANGED' using errcode='40001'; end if;
 for v_issue in select value from jsonb_array_elements(p_issues) loop
  if jsonb_typeof(v_issue) is distinct from 'object'
    or coalesce(v_issue->>'code','') !~ '^[A-Z][A-Z0-9_]{2,95}$'
    or coalesce(v_issue->>'severity','') not in ('info','warning','blocker')
    or coalesce(v_issue->>'message','')='' or length(v_issue->>'message')>1000
    or (v_issue ? 'field_name' and length(coalesce(v_issue->>'field_name',''))>128)
    or (v_issue ? 'details' and jsonb_typeof(v_issue->'details')<>'object') then
   raise exception 'INVALID_VALIDATION_ISSUE_PAYLOAD' using errcode='22023';
  end if;
  v_count:=v_count+1;
  if v_issue->>'severity'='blocker' then v_blockers:=v_blockers+1;
  elsif v_issue->>'severity'='warning' then v_warnings:=v_warnings+1; end if;
 end loop;
 if (p_status='passed' and v_blockers>0) or (p_status='blocked' and v_blockers=0) then
  raise exception 'VALIDATION_STATUS_ISSUE_MISMATCH' using errcode='22023';
 end if;
 insert into public.validation_runs(tenant_id,shipment_id,revision_number,revision_hash,ruleset_version,profile_id,profile_version,status,summary,schema_version)
 values(p_tenant_id,p_shipment_id,p_revision_number,p_revision_hash,v_profile.version,v_profile.id,v_profile.version,p_status,p_summary,'shipment-validation-v1.1.0') returning id into v_run_id;
 for v_issue in select value from jsonb_array_elements(p_issues) loop
  insert into public.validation_issues(tenant_id,validation_run_id,code,field_name,severity,message,details)
  values(p_tenant_id,v_run_id,v_issue->>'code',nullif(v_issue->>'field_name',''),v_issue->>'severity',v_issue->>'message',coalesce(v_issue->'details','{}'::jsonb));
 end loop;
 if v_blockers>0 then
  update public.shipments set state='exception',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id and current_revision=p_revision_number;
 elsif v_shipment.state not in ('needs_information','approved','output_generated')
   and not exists(select 1 from public.conflicts c where c.tenant_id=p_tenant_id and c.shipment_id=p_shipment_id and c.severity='blocker' and c.status='open') then
  update public.shipments set state='ready_for_approval',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id and current_revision=p_revision_number;
 end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','validation.run_recorded','validation_run',v_run_id,
 jsonb_build_object('shipment_id',p_shipment_id,'revision_number',p_revision_number,'profile_id',v_profile.id,'profile_version',v_profile.version,'status',p_status,'issue_count',v_count,'blocker_count',v_blockers,'warning_count',v_warnings));
 return jsonb_build_object('validation_run_id',v_run_id,'status',p_status,'issue_count',v_count,'blocker_count',v_blockers,'warning_count',v_warnings);
end;$function$;
revoke all on function public.review_record_validation_run(uuid,uuid,uuid,integer,text,uuid,integer,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.review_record_validation_run(uuid,uuid,uuid,integer,text,uuid,integer,text,jsonb,jsonb) to service_role;
