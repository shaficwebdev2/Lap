-- Phase 25: isolate immutable output profile versions by target system and message type.
-- Existing profiles are preserved as generic/custom/default.
alter table public.tenant_output_profiles
  add column if not exists target_system text not null default 'generic',
  add column if not exists message_type text not null default 'custom',
  add column if not exists profile_key text not null default 'default';

alter table public.tenant_output_profiles
  add constraint tenant_output_profiles_target_system_check
    check (target_system ~ '^[a-z][a-z0-9_-]{1,39}$'),
  add constraint tenant_output_profiles_message_type_check
    check (message_type in ('custom','awmds','awbolds','sad')),
  add constraint tenant_output_profiles_profile_key_check
    check (profile_key ~ '^[a-z][a-z0-9_-]{1,59}$');

drop index if exists public.tenant_output_profiles_one_active_idx;
create unique index tenant_output_profiles_one_active_scope_idx
  on public.tenant_output_profiles(tenant_id,target_system,message_type,profile_key)
  where is_active=true;
alter table public.tenant_output_profiles drop constraint if exists tenant_output_profiles_tenant_id_version_key;
create unique index tenant_output_profiles_scope_version_unique_idx
  on public.tenant_output_profiles(tenant_id,target_system,message_type,profile_key,version);
create index tenant_output_profiles_scope_version_idx
  on public.tenant_output_profiles(tenant_id,target_system,message_type,profile_key,version desc);

create or replace function public.review_save_output_profile_v2(
 p_tenant_id uuid,p_actor_user_id uuid,p_profile_id uuid,p_name text,
 p_target_system text,p_message_type text,p_profile_key text,
 p_csv_columns jsonb,p_xml_mapping jsonb,p_xsd_storage_object_key text,p_publish boolean
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_profile public.tenant_output_profiles%rowtype;v_version integer;v_previous_id uuid;
begin
 perform 1 from public.tenants where id=p_tenant_id for update;
 if not found then raise exception 'TENANT_NOT_FOUND' using errcode='P0002';end if;
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.manage_profile') then raise exception 'OUTPUT_PROFILE_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_name is null or length(trim(p_name)) not between 1 and 120
   or p_target_system is null or p_target_system !~ '^[a-z][a-z0-9_-]{1,39}$'
   or p_message_type is null or p_message_type not in ('custom','awmds','awbolds','sad')
   or p_profile_key is null or p_profile_key !~ '^[a-z][a-z0-9_-]{1,59}$'
   or jsonb_typeof(p_csv_columns) is distinct from 'array'
   or jsonb_typeof(p_xml_mapping) is distinct from 'object'
   or jsonb_array_length(p_csv_columns)>200 then
   raise exception 'INVALID_OUTPUT_PROFILE' using errcode='22023';
 end if;
 if p_profile_id is not null then
   select id into v_previous_id from public.tenant_output_profiles
    where id=p_profile_id and tenant_id=p_tenant_id and target_system=p_target_system
      and message_type=p_message_type and profile_key=p_profile_key for update;
   if not found then raise exception 'OUTPUT_PROFILE_NOT_FOUND_OR_SCOPE_MISMATCH' using errcode='P0002';end if;
 end if;
 if p_xsd_storage_object_key is not null and
   (p_xsd_storage_object_key !~ ('^'||p_tenant_id::text||'/schemas/[a-f0-9]{64}[.]xsd$')
    or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=p_xsd_storage_object_key)) then
   raise exception 'OUTPUT_XSD_NOT_FOUND' using errcode='22023';
 end if;
 if p_publish then
   if jsonb_array_length(p_csv_columns)=0 and coalesce(p_xml_mapping->'root'->>'name','')='' then
     raise exception 'OUTPUT_PROFILE_HAS_NO_PUBLISHED_OUTPUT' using errcode='22023';
   end if;
   if coalesce(p_xml_mapping->'root'->>'name','')<>'' and
      (coalesce(p_xml_mapping->'root'->>'name','') !~ '^([A-Za-z_][A-Za-z0-9_.-]*:)?[A-Za-z_][A-Za-z0-9_.-]*$'
       or jsonb_typeof(p_xml_mapping->'root'->'children') is distinct from 'array'
       or p_xsd_storage_object_key is null) then
     raise exception 'XML_MAPPING_OR_XSD_NOT_CONFIGURED' using errcode='22023';
   end if;
 end if;
 select coalesce(max(version),0)+1 into v_version from public.tenant_output_profiles
  where tenant_id=p_tenant_id;
 insert into public.tenant_output_profiles(tenant_id,name,version,target_system,message_type,profile_key,csv_columns,xml_mapping,xsd_storage_object_key,is_active,is_published,created_by,updated_by)
 values(p_tenant_id,trim(p_name),v_version,p_target_system,p_message_type,p_profile_key,p_csv_columns,p_xml_mapping,p_xsd_storage_object_key,false,false,p_actor_user_id,p_actor_user_id)
 returning * into v_profile;
 if p_publish then
   update public.tenant_output_profiles set is_active=false
    where tenant_id=p_tenant_id and target_system=p_target_system and message_type=p_message_type and profile_key=p_profile_key and id<>v_profile.id and is_active=true;
   update public.tenant_output_profiles set is_active=true,is_published=true,updated_at=now()
    where id=v_profile.id and tenant_id=p_tenant_id returning * into v_profile;
 end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','output.profile_saved','tenant_output_profile',v_profile.id,
 jsonb_build_object('version',v_profile.version,'target_system',v_profile.target_system,'message_type',v_profile.message_type,'profile_key',v_profile.profile_key,'csv_column_count',jsonb_array_length(v_profile.csv_columns),'xml_mapping_configured',v_profile.xml_mapping<>'{}'::jsonb,'published',v_profile.is_published,'based_on_profile_id',v_previous_id));
 return jsonb_build_object('id',v_profile.id,'name',v_profile.name,'version',v_profile.version,'target_system',v_profile.target_system,'message_type',v_profile.message_type,'profile_key',v_profile.profile_key,'csv_columns',v_profile.csv_columns,'xml_mapping',v_profile.xml_mapping,'xsd_storage_object_key',v_profile.xsd_storage_object_key,'is_active',v_profile.is_active,'is_published',v_profile.is_published);
end;$function$;
revoke all on function public.review_save_output_profile_v2(uuid,uuid,uuid,text,text,text,text,jsonb,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.review_save_output_profile_v2(uuid,uuid,uuid,text,text,text,text,jsonb,jsonb,text,boolean) to service_role;
