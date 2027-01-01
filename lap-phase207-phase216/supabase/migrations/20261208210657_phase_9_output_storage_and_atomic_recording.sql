-- Phase 9: private generated-output storage and approval-bound output records.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('shipment-outputs','shipment-outputs',false,52428800,array['text/csv','application/xml'])
on conflict(id) do update set public=false,file_size_limit=52428800,allowed_mime_types=array['text/csv','application/xml'];

drop policy if exists tenant_members_read_generated_shipment_outputs on storage.objects;
create policy tenant_members_read_generated_shipment_outputs on storage.objects for select to authenticated using (
 bucket_id='shipment-outputs' and exists (
  select 1 from public.outputs o
  where o.storage_bucket='shipment-outputs' and o.storage_object_key=objects.name
    and app_private.has_tenant_permission(auth.uid(),o.tenant_id,'outputs.download')
 )
);

create or replace function public.review_record_generated_output(
 p_tenant_id uuid,p_shipment_id uuid,p_actor_user_id uuid,p_revision_number integer,p_revision_hash text,
 p_approval_id uuid,p_output_type text,p_profile_version integer,p_generator_version text,
 p_storage_bucket text,p_storage_object_key text,p_sha256_hex text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_shipment public.shipments%rowtype; v_revision public.shipment_revisions%rowtype; v_approval public.approvals%rowtype; v_output_id uuid; v_existing public.outputs%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.generate') then raise exception 'OUTPUT_GENERATION_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if p_output_type not in ('csv','xml') or p_storage_bucket<>'shipment-outputs' or p_profile_version<1 or p_generator_version is null or length(p_generator_version) not between 1 and 80 or p_sha256_hex !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_OUTPUT_METADATA' using errcode='22023'; end if;
 if p_storage_object_key !~ ('^'||p_tenant_id::text||'/'||p_shipment_id::text||'/revision-'||p_revision_number::text||'/'||p_output_type||'-[a-f0-9]{64}[.]'||p_output_type||'$') then raise exception 'INVALID_OUTPUT_STORAGE_KEY' using errcode='22023'; end if;
 select * into v_shipment from public.shipments where id=p_shipment_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'SHIPMENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_shipment.current_revision<>p_revision_number or v_shipment.state not in ('approved','output_generated') then raise exception 'SHIPMENT_NOT_APPROVED_FOR_OUTPUT' using errcode='55000'; end if;
 select * into v_revision from public.shipment_revisions where tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_revision_number;
 if not found or v_revision.revision_hash is distinct from p_revision_hash then raise exception 'SHIPMENT_REVISION_HASH_CONFLICT' using errcode='40001'; end if;
 select * into v_approval from public.approvals where id=p_approval_id and tenant_id=p_tenant_id and shipment_id=p_shipment_id and revision_number=p_revision_number;
 if not found or v_approval.revision_hash is distinct from p_revision_hash then raise exception 'SHIPMENT_APPROVAL_NOT_FOUND' using errcode='55000'; end if;
 if not exists(select 1 from public.validation_runs vr where vr.id=v_approval.validation_run_id and vr.tenant_id=p_tenant_id and vr.shipment_id=p_shipment_id and vr.revision_number=p_revision_number and vr.revision_hash=p_revision_hash) then raise exception 'CURRENT_REVISION_NOT_VALIDATED' using errcode='55000'; end if;
 if exists(select 1 from public.validation_issues vi where vi.tenant_id=p_tenant_id and vi.validation_run_id=v_approval.validation_run_id and vi.severity='blocker' and vi.resolved_at is null) then raise exception 'UNRESOLVED_VALIDATION_BLOCKERS' using errcode='55000'; end if;
 if exists(select 1 from public.conflicts c where c.tenant_id=p_tenant_id and c.shipment_id=p_shipment_id and c.severity='blocker' and c.status='open') then raise exception 'UNRESOLVED_SHIPMENT_CONFLICTS' using errcode='55000'; end if;
 if not exists(select 1 from storage.objects so where so.bucket_id=p_storage_bucket and so.name=p_storage_object_key) then raise exception 'OUTPUT_OBJECT_NOT_FOUND' using errcode='55000'; end if;
 insert into public.outputs(tenant_id,shipment_id,approval_id,output_type,profile_or_template_version,generator_version,storage_bucket,storage_object_key,sha256_hex)
 values(p_tenant_id,p_shipment_id,p_approval_id,p_output_type,p_profile_version,p_generator_version,p_storage_bucket,p_storage_object_key,p_sha256_hex)
 on conflict(storage_bucket,storage_object_key) do nothing returning id into v_output_id;
 if v_output_id is null then
  select * into v_existing from public.outputs where storage_bucket=p_storage_bucket and storage_object_key=p_storage_object_key;
  if not found or v_existing.tenant_id<>p_tenant_id or v_existing.shipment_id<>p_shipment_id or v_existing.sha256_hex<>p_sha256_hex or v_existing.approval_id<>p_approval_id then raise exception 'OUTPUT_IDEMPOTENCY_CONFLICT' using errcode='23505'; end if;
  v_output_id:=v_existing.id;
 end if;
 update public.shipments set state='output_generated',updated_at=now() where id=p_shipment_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','shipment.output_generated','output',v_output_id,jsonb_build_object('shipment_id',p_shipment_id,'approval_id',p_approval_id,'revision_number',p_revision_number,'output_type',p_output_type,'sha256_hex',p_sha256_hex));
 return jsonb_build_object('output_id',v_output_id,'shipment_id',p_shipment_id,'output_type',p_output_type,'sha256_hex',p_sha256_hex,'storage_bucket',p_storage_bucket,'storage_object_key',p_storage_object_key);
end;$function$;
revoke all on function public.review_record_generated_output(uuid,uuid,uuid,integer,text,uuid,text,integer,text,text,text,text) from public,anon,authenticated;
grant execute on function public.review_record_generated_output(uuid,uuid,uuid,integer,text,uuid,text,integer,text,text,text,text) to service_role;
