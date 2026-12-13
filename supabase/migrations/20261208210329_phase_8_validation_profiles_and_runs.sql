-- Phase 8: versioned tenant validation profiles and atomic validation history.
-- Existing shipment/document foundation tables are reused.

create table if not exists public.tenant_validation_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  version integer not null default 1 check (version > 0),
  rules jsonb not null default '[]'::jsonb check (jsonb_typeof(rules) = 'array' and jsonb_array_length(rules) <= 500),
  is_active boolean not null default false,
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id,id),
  unique (tenant_id,version)
);
create unique index if not exists tenant_validation_profiles_one_active_idx on public.tenant_validation_profiles(tenant_id) where is_active=true;

alter table public.validation_runs add column if not exists revision_hash text;
alter table public.validation_runs add column if not exists profile_id uuid;
alter table public.validation_runs add column if not exists profile_version integer;
alter table public.validation_runs add column if not exists summary jsonb not null default '{}'::jsonb;
alter table public.validation_runs add column if not exists schema_version text not null default 'shipment-validation-v1.0.0';
alter table public.validation_issues add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.validation_runs add constraint validation_runs_tenant_profile_fkey foreign key(tenant_id,profile_id) references public.tenant_validation_profiles(tenant_id,id);
alter table public.validation_runs add constraint validation_runs_profile_version_check check(profile_version is null or profile_version>0);
alter table public.validation_issues add constraint validation_issues_details_object_check check(jsonb_typeof(details)='object');

alter table public.tenant_validation_profiles enable row level security;
drop policy if exists tenant_validation_profiles_read on public.tenant_validation_profiles;
create policy tenant_validation_profiles_read on public.tenant_validation_profiles for select to authenticated using (app_private.is_active_tenant_member(tenant_id));
revoke all on public.tenant_validation_profiles from anon,authenticated;
grant select on public.tenant_validation_profiles to authenticated;

insert into public.permissions(code,description) values
 ('validation.run','Run validation against the current shipment revision'),
 ('validation.manage_profile','Configure and publish tenant validation rules')
on conflict (code) do nothing;

insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r cross join public.permissions p
where r.scope='tenant' and r.code in ('company_admin','operations_manager','document_officer','reviewer_approver')
  and p.code='validation.run'
on conflict do nothing;
insert into public.role_permissions(role_id,permission_code)
select r.id,p.code from public.roles r cross join public.permissions p
where r.scope='tenant' and r.code in ('company_admin')
  and p.code='validation.manage_profile'
on conflict do nothing;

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
   if jsonb_typeof(v_rule) is distinct from 'object'
      or coalesce(v_rule->>'field_name','') !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,7}$'
      or coalesce(v_rule->>'rule_code','') not in ('required','pattern','enum','number_min','number_max','integer','date_iso','non_empty_array','weight_positive','package_count_positive')
      or coalesce(v_rule->>'severity','blocker') not in ('info','warning','blocker')
      or (v_rule ? 'enabled' and jsonb_typeof(v_rule->'enabled')<>'boolean')
      or (v_rule ? 'params' and jsonb_typeof(v_rule->'params')<>'object') then
       raise exception 'INVALID_VALIDATION_RULE_AT_INDEX_%',v_idx using errcode='22023';
   end if;
   if v_rule->>'rule_code'='pattern' and (length(coalesce(v_rule->'params'->>'pattern',''))>128 or coalesce(v_rule->'params'->>'pattern','') ~ '[()|\\]' or coalesce(v_rule->'params'->>'pattern','') ~ '\.\*') then raise exception 'INVALID_VALIDATION_PATTERN' using errcode='22023'; end if;
   if v_rule->>'rule_code'='enum' then if jsonb_typeof(v_rule->'params'->'values') is distinct from 'array' then raise exception 'INVALID_VALIDATION_ENUM' using errcode='22023'; end if; if jsonb_array_length(v_rule->'params'->'values') not between 1 and 100 then raise exception 'INVALID_VALIDATION_ENUM' using errcode='22023'; end if; end if;
 end loop;
 if p_profile_id is null then
   select coalesce(max(version),0)+1 into v_version from public.tenant_validation_profiles where tenant_id=p_tenant_id;
   insert into public.tenant_validation_profiles(tenant_id,name,version,rules,is_active,is_published,created_by,updated_by)
   values(p_tenant_id,trim(p_name),v_version,p_rules,false,false,p_actor_user_id,p_actor_user_id) returning * into v_profile;
 else
   select * into v_profile from public.tenant_validation_profiles where id=p_profile_id and tenant_id=p_tenant_id for update;
   if not found then raise exception 'VALIDATION_PROFILE_NOT_FOUND' using errcode='P0002'; end if;
   v_version:=v_profile.version+1;
   update public.tenant_validation_profiles set name=trim(p_name),version=v_version,rules=p_rules,is_published=false,is_active=false,updated_by=p_actor_user_id,updated_at=now() where id=p_profile_id and tenant_id=p_tenant_id returning * into v_profile;
 end if;
 if p_publish then
   update public.tenant_validation_profiles set is_active=false where tenant_id=p_tenant_id and id<>v_profile.id and is_active=true;
   update public.tenant_validation_profiles set is_active=true,is_published=true,updated_at=now() where id=v_profile.id and tenant_id=p_tenant_id returning * into v_profile;
 end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','validation.profile_saved','validation_profile',v_profile.id,jsonb_build_object('version',v_profile.version,'rule_count',jsonb_array_length(v_profile.rules),'published',v_profile.is_published));
 return jsonb_build_object('id',v_profile.id,'name',v_profile.name,'version',v_profile.version,'rules',v_profile.rules,'is_active',v_profile.is_active,'is_published',v_profile.is_published);
end;$function$;

create or replace function public.review_persist_validation_run(
 p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_expected_revision integer,p_expected_revision_hash text,
 p_profile_id uuid,p_profile_version integer,p_issues jsonb,p_schema_version text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_shipment public.shipments%rowtype; v_revision public.shipment_revisions%rowtype; v_profile public.tenant_validation_profiles%rowtype; v_run_id uuid; v_issue jsonb; v_blockers integer:=0; v_warnings integer:=0; v_count integer:=0; v_status text;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'validation.run') then raise exception 'VALIDATION_RUN_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if jsonb_typeof(p_issues) is distinct from 'array' or jsonb_array_length(p_issues)>2000 then raise exception 'INVALID_VALIDATION_ISSUES' using errcode='22023'; end if;
 if length(coalesce(p_schema_version,'')) not between 1 and 80 then raise exception 'INVALID_VALIDATION_SCHEMA_VERSION' using errcode='22023'; end if;
 select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_shipment.current_revision<>p_expected_revision then raise exception 'SHIPMENT_REVISION_CONFLICT' using errcode='40001'; end if;
 if v_shipment.state in ('approved','output_generated') then raise exception 'SHIPMENT_ALREADY_APPROVED' using errcode='55000'; end if;
 select * into v_revision from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_expected_revision;
 if not found then raise exception 'CURRENT_SHIPMENT_REVISION_MISSING' using errcode='55000'; end if;
 if v_revision.revision_hash is distinct from p_expected_revision_hash then raise exception 'SHIPMENT_REVISION_HASH_CONFLICT' using errcode='40001'; end if;
 select * into v_profile from public.tenant_validation_profiles where id=p_profile_id and tenant_id=p_tenant_id and is_active=true and is_published=true;
 if not found or v_profile.version<>p_profile_version then raise exception 'VALIDATION_PROFILE_CHANGED' using errcode='40001'; end if;
 for v_issue in select value from jsonb_array_elements(p_issues) loop
   v_count:=v_count+1;
   if jsonb_typeof(v_issue) is distinct from 'object'
      or coalesce(v_issue->>'code','') !~ '^[A-Z0-9_]{1,96}$'
      or coalesce(v_issue->>'severity','') not in ('info','warning','blocker')
      or coalesce(v_issue->>'message','')='' or length(v_issue->>'message')>1000
      or (v_issue ? 'field_name' and jsonb_typeof(v_issue->'field_name') not in ('string','null'))
      or (v_issue ? 'details' and jsonb_typeof(v_issue->'details')<>'object') then raise exception 'INVALID_VALIDATION_ISSUE_PAYLOAD' using errcode='22023'; end if;
   if v_issue->>'severity'='blocker' then v_blockers:=v_blockers+1; elsif v_issue->>'severity'='warning' then v_warnings:=v_warnings+1; end if;
 end loop;
 v_status:=case when v_blockers>0 then 'blocked' when v_warnings>0 then 'review_required' else 'passed' end;
 insert into public.validation_runs(tenant_id,shipment_id,revision_number,ruleset_version,status,revision_hash,profile_id,profile_version,summary,schema_version)
 values(p_tenant_id,p_shipment_id,p_expected_revision,v_profile.version,v_status,v_revision.revision_hash,v_profile.id,v_profile.version,
 jsonb_build_object('issue_count',v_count,'blocker_count',v_blockers,'warning_count',v_warnings),p_schema_version) returning id into v_run_id;
 for v_issue in select value from jsonb_array_elements(p_issues) loop
   insert into public.validation_issues(tenant_id,validation_run_id,code,field_name,severity,message,details)
   values(p_tenant_id,v_run_id,v_issue->>'code',nullif(v_issue->>'field_name','') ,v_issue->>'severity',v_issue->>'message',coalesce(v_issue->'details','{}'::jsonb));
 end loop;
 update public.shipments set state=case when v_blockers=0 then 'ready_for_approval' else 'needs_review' end,updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','shipment.validation_completed','shipment',p_shipment_id,jsonb_build_object('validation_run_id',v_run_id,'revision_number',p_expected_revision,'profile_id',v_profile.id,'profile_version',v_profile.version,'status',v_status,'issue_count',v_count,'blocker_count',v_blockers,'warning_count',v_warnings));
 return jsonb_build_object('validation_run_id',v_run_id,'shipment_id',p_shipment_id,'revision_number',p_expected_revision,'status',v_status,'issue_count',v_count,'blocker_count',v_blockers,'warning_count',v_warnings,'profile_version',v_profile.version);
end;$function$;

revoke all on function public.review_save_validation_profile(uuid,uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
revoke all on function public.review_persist_validation_run(uuid,uuid,uuid,integer,text,uuid,integer,jsonb,text) from public,anon,authenticated;
grant execute on function public.review_save_validation_profile(uuid,uuid,uuid,text,jsonb,boolean) to service_role;
grant execute on function public.review_persist_validation_run(uuid,uuid,uuid,integer,text,uuid,integer,jsonb,text) to service_role;
