-- Phase 26: pin every generated output to its exact profile scope and schema digest.
-- Existing outputs are retained and receive generic/custom/default scope metadata.
alter table public.outputs
  add column if not exists output_profile_id uuid,
  add column if not exists target_system text not null default 'generic',
  add column if not exists message_type text not null default 'custom',
  add column if not exists profile_key text not null default 'default',
  add column if not exists schema_sha256_hex text;

do $block$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.outputs'::regclass and conname='outputs_output_profile_id_fkey') then
    alter table public.outputs add constraint outputs_output_profile_id_fkey
      foreign key (output_profile_id) references public.tenant_output_profiles(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.outputs'::regclass and conname='outputs_target_system_check') then
    alter table public.outputs add constraint outputs_target_system_check
      check (target_system ~ '^[a-z][a-z0-9_-]{1,39}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.outputs'::regclass and conname='outputs_message_type_check') then
    alter table public.outputs add constraint outputs_message_type_check
      check (message_type in ('custom','awmds','awbolds','sad'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.outputs'::regclass and conname='outputs_profile_key_check') then
    alter table public.outputs add constraint outputs_profile_key_check
      check (profile_key ~ '^[a-z][a-z0-9_-]{1,59}$');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.outputs'::regclass and conname='outputs_schema_sha256_check') then
    alter table public.outputs add constraint outputs_schema_sha256_check
      check (schema_sha256_hex is null or schema_sha256_hex ~ '^[a-f0-9]{64}$');
  end if;
end;
$block$;

create index if not exists outputs_tenant_output_scope_idx
  on public.outputs(tenant_id,target_system,message_type,profile_key,created_at desc);

create or replace function public.review_record_generated_output_v2(
 p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_revision_number integer,p_revision_hash text,
 p_approval_id uuid,p_output_type text,p_profile_version integer,p_generator_version text,
 p_output_profile_id uuid,p_target_system text,p_message_type text,p_profile_key text,p_schema_sha256_hex text,
 p_storage_bucket text,p_storage_object_key text,p_sha256_hex text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 v_shipment public.shipments%rowtype;
 v_revision public.shipment_revisions%rowtype;
 v_approval public.approvals%rowtype;
 v_profile public.tenant_output_profiles%rowtype;
 v_output_id uuid;
 v_existing public.outputs%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.generate') then
   raise exception 'OUTPUT_GENERATION_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_output_type is null or p_output_type not in ('csv','xml') or p_storage_bucket is null or p_storage_bucket<>'shipment-outputs'
   or p_storage_object_key is null or p_sha256_hex is null or p_revision_number is null
   or p_profile_version is null or p_profile_version<1 or p_generator_version is null or length(p_generator_version) not between 1 and 80
   or p_sha256_hex !~ '^[a-f0-9]{64}$'
   or p_target_system is null or p_target_system !~ '^[a-z][a-z0-9_-]{1,39}$'
   or p_message_type is null or p_message_type not in ('custom','awmds','awbolds','sad')
   or p_profile_key is null or p_profile_key !~ '^[a-z][a-z0-9_-]{1,59}$' then
   raise exception 'INVALID_OUTPUT_METADATA' using errcode='22023';
 end if;
 if p_storage_object_key !~ ('^'||p_tenant_id::text||'/'||p_shipment_id::text||'/revision-'||p_revision_number::text||'/'||p_output_type||'-[a-f0-9]{64}[.]'||p_output_type||'$') then
   raise exception 'INVALID_OUTPUT_STORAGE_KEY' using errcode='22023';
 end if;
 if p_output_profile_id is null then
   if p_output_type<>'csv' or p_target_system<>'generic' or p_message_type<>'custom' or p_profile_key<>'default'
      or p_profile_version<>1 or p_schema_sha256_hex is not null then
     raise exception 'OUTPUT_PROFILE_PROVENANCE_REQUIRED' using errcode='22023';
   end if;
 else
   select * into v_profile from public.tenant_output_profiles
    where id=p_output_profile_id and tenant_id=p_tenant_id for share;
   if not found or v_profile.version<>p_profile_version or v_profile.target_system<>p_target_system
      or v_profile.message_type<>p_message_type or v_profile.profile_key<>p_profile_key
      or not v_profile.is_active or not v_profile.is_published then
     raise exception 'OUTPUT_PROFILE_PROVENANCE_MISMATCH' using errcode='55000';
   end if;
   if p_output_type='xml' then
     if p_target_system<>'asycuda_world' or p_message_type not in ('awmds','awbolds','sad')
        or p_schema_sha256_hex !~ '^[a-f0-9]{64}$'
        or v_profile.xsd_storage_object_key is distinct from p_tenant_id::text||'/schemas/'||p_schema_sha256_hex||'.xsd'
        or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=v_profile.xsd_storage_object_key) then
       raise exception 'OUTPUT_SCHEMA_PROVENANCE_MISMATCH' using errcode='55000';
     end if;
   elsif p_message_type<>'custom' or p_schema_sha256_hex is not null then
     raise exception 'CSV_SCHEMA_PROVENANCE_NOT_ALLOWED' using errcode='22023';
   end if;
 end if;
 select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_shipment.current_revision<>p_revision_number or v_shipment.state not in ('approved','output_generated') then
   raise exception 'SHIPMENT_NOT_APPROVED_FOR_OUTPUT' using errcode='55000';
 end if;
 select * into v_revision from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_revision_number;
 if not found or v_revision.revision_hash is distinct from p_revision_hash then raise exception 'SHIPMENT_REVISION_HASH_CONFLICT' using errcode='40001'; end if;
 select * into v_approval from public.approvals where id=p_approval_id and tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_revision_number;
 if not found or v_approval.revision_hash is distinct from p_revision_hash then raise exception 'SHIPMENT_APPROVAL_NOT_FOUND' using errcode='55000'; end if;
 if not exists(select 1 from public.validation_runs vr where vr.id=v_approval.validation_run_id and vr.tenant_id=p_tenant_id and vr.shipment_id=p_shipment_id and vr.revision_number=p_revision_number and vr.revision_hash=p_revision_hash) then raise exception 'CURRENT_REVISION_NOT_VALIDATED' using errcode='55000'; end if;
 if exists(select 1 from public.validation_issues vi where vi.tenant_id=p_tenant_id and vi.validation_run_id=v_approval.validation_run_id and vi.severity='blocker' and vi.resolved_at is null) then raise exception 'UNRESOLVED_VALIDATION_BLOCKERS' using errcode='55000'; end if;
 if exists(select 1 from public.conflicts c where c.tenant_id=p_tenant_id and c.shipment_id=p_shipment_id and c.severity='blocker' and c.status='open') then raise exception 'UNRESOLVED_SHIPMENT_CONFLICTS' using errcode='55000'; end if;
 if not exists(select 1 from storage.objects so where so.bucket_id=p_storage_bucket and so.name=p_storage_object_key) then raise exception 'OUTPUT_OBJECT_NOT_FOUND' using errcode='55000'; end if;
 insert into public.outputs(tenant_id,shipment_id,approval_id,output_type,profile_or_template_version,generator_version,output_profile_id,target_system,message_type,profile_key,schema_sha256_hex,storage_bucket,storage_object_key,sha256_hex)
 values(p_tenant_id,p_shipment_id,p_approval_id,p_output_type,p_profile_version,p_generator_version,p_output_profile_id,p_target_system,p_message_type,p_profile_key,p_schema_sha256_hex,p_storage_bucket,p_storage_object_key,p_sha256_hex)
 on conflict(storage_bucket,storage_object_key) do nothing returning id into v_output_id;
 if v_output_id is null then
   select * into v_existing from public.outputs where storage_bucket=p_storage_bucket and storage_object_key=p_storage_object_key;
   if not found or v_existing.tenant_id<>p_tenant_id or v_existing.shipment_id<>p_shipment_id
     or v_existing.sha256_hex<>p_sha256_hex or v_existing.approval_id<>p_approval_id
     or v_existing.output_profile_id is distinct from p_output_profile_id
     or v_existing.target_system<>p_target_system or v_existing.message_type<>p_message_type
     or v_existing.profile_key<>p_profile_key or v_existing.schema_sha256_hex is distinct from p_schema_sha256_hex then
     raise exception 'OUTPUT_IDEMPOTENCY_CONFLICT' using errcode='23505';
   end if;
   v_output_id:=v_existing.id;
 end if;
 update public.shipments set state='output_generated',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','shipment.output_generated','output',v_output_id,
 jsonb_build_object('shipment_id',p_shipment_id,'approval_id',p_approval_id,'revision_number',p_revision_number,
 'output_type',p_output_type,'sha256_hex',p_sha256_hex,'output_profile_id',p_output_profile_id,
 'target_system',p_target_system,'message_type',p_message_type,'profile_key',p_profile_key,'schema_sha256_hex',p_schema_sha256_hex));
 return jsonb_build_object('output_id',v_output_id,'shipment_id',p_shipment_id,'output_type',p_output_type,
 'sha256_hex',p_sha256_hex,'storage_bucket',p_storage_bucket,'storage_object_key',p_storage_object_key,
 'output_profile_id',p_output_profile_id,'target_system',p_target_system,'message_type',p_message_type,
 'profile_key',p_profile_key,'schema_sha256_hex',p_schema_sha256_hex);
end;$function$;
revoke all on function public.review_record_generated_output_v2(uuid,uuid,uuid,integer,text,uuid,text,integer,text,uuid,text,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.review_record_generated_output_v2(uuid,uuid,uuid,integer,text,uuid,text,integer,text,uuid,text,text,text,text,text,text,text) to service_role;

-- Keep older application instances safe during a rolling deploy: legacy CSV calls
-- are upgraded to the provenance-aware RPC; legacy XML calls fail closed.
create or replace function public.review_record_generated_output(
 p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_revision_number integer,p_revision_hash text,
 p_approval_id uuid,p_output_type text,p_profile_version integer,p_generator_version text,
 p_storage_bucket text,p_storage_object_key text,p_sha256_hex text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_profile public.tenant_output_profiles%rowtype;
begin
 if p_output_type<>'csv' then raise exception 'OUTPUT_PROVENANCE_UPGRADE_REQUIRED' using errcode='55000'; end if;
 select * into v_profile from public.tenant_output_profiles
  where tenant_id=p_tenant_id and target_system='generic' and message_type='custom' and profile_key='default'
    and is_active=true and is_published=true order by version desc limit 1 for share;
 if found then
   if v_profile.version<>p_profile_version then raise exception 'OUTPUT_PROFILE_PROVENANCE_MISMATCH' using errcode='55000'; end if;
   return public.review_record_generated_output_v2(p_tenant_id,p_shipment_id,p_actor_user_id,p_revision_number,p_revision_hash,
    p_approval_id,p_output_type,p_profile_version,p_generator_version,v_profile.id,'generic','custom','default',null,
    p_storage_bucket,p_storage_object_key,p_sha256_hex);
 end if;
 if p_profile_version<>1 then raise exception 'OUTPUT_PROFILE_PROVENANCE_MISMATCH' using errcode='55000'; end if;
 return public.review_record_generated_output_v2(p_tenant_id,p_shipment_id,p_actor_user_id,p_revision_number,p_revision_hash,
  p_approval_id,p_output_type,p_profile_version,p_generator_version,null,'generic','custom','default',null,
  p_storage_bucket,p_storage_object_key,p_sha256_hex);
end;$function$;
revoke all on function public.review_record_generated_output(uuid,uuid,uuid,integer,text,uuid,text,integer,text,text,text,text) from public,anon,authenticated;
grant execute on function public.review_record_generated_output(uuid,uuid,uuid,integer,text,uuid,text,integer,text,text,text,text) to service_role;
