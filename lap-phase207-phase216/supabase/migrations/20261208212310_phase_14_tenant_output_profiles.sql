create table if not exists public.tenant_output_profiles(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 120),version integer not null default 1 check(version>0),
 csv_columns jsonb not null default '[]'::jsonb check(jsonb_typeof(csv_columns)='array' and jsonb_array_length(csv_columns)<=200),
 xml_mapping jsonb not null default '{}'::jsonb check(jsonb_typeof(xml_mapping)='object'),
 xsd_storage_object_key text,is_active boolean not null default false,is_published boolean not null default false,
 created_by uuid references auth.users(id) on delete set null,updated_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(tenant_id,id),unique(tenant_id,version)
);
create unique index if not exists tenant_output_profiles_one_active_idx on public.tenant_output_profiles(tenant_id) where is_active=true;
create index if not exists tenant_output_profiles_created_by_idx on public.tenant_output_profiles(created_by) where created_by is not null;
create index if not exists tenant_output_profiles_updated_by_idx on public.tenant_output_profiles(updated_by) where updated_by is not null;
alter table public.tenant_output_profiles enable row level security;
create policy tenant_output_profiles_member_read on public.tenant_output_profiles for select to authenticated using(app_private.is_active_tenant_member(tenant_id));
revoke all on public.tenant_output_profiles from anon,authenticated;grant select on public.tenant_output_profiles to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('shipment-schemas','shipment-schemas',false,5242880,array['application/xml','text/xml']) on conflict(id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['application/xml','text/xml'];
create policy tenant_admin_read_output_schemas on storage.objects for select to authenticated using(bucket_id='shipment-schemas' and app_private.has_tenant_permission(auth.uid(),(storage.foldername(name))[1]::uuid,'outputs.manage_profile'));
insert into public.permissions(code,description) values('outputs.manage_profile','Configure tenant CSV/XML output mappings and XSD schemas') on conflict(code) do nothing;
insert into public.role_permissions(role_id,permission_code) select id,'outputs.manage_profile' from public.roles where scope='tenant' and code='company_admin' on conflict do nothing;

create or replace function public.review_save_output_profile(p_tenant_id uuid,p_actor_user_id uuid,p_profile_id uuid,p_name text,p_csv_columns jsonb,p_xml_mapping jsonb,p_xsd_storage_object_key text,p_publish boolean) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_profile public.tenant_output_profiles%rowtype;v_version integer;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'outputs.manage_profile') then raise exception 'OUTPUT_PROFILE_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_name is null or length(trim(p_name)) not between 1 and 120 or jsonb_typeof(p_csv_columns) is distinct from 'array' or jsonb_typeof(p_xml_mapping) is distinct from 'object' then raise exception 'INVALID_OUTPUT_PROFILE' using errcode='22023';end if;
 if jsonb_array_length(p_csv_columns)>200 then raise exception 'INVALID_OUTPUT_PROFILE' using errcode='22023';end if;
 if p_xsd_storage_object_key is not null and (p_xsd_storage_object_key !~ ('^'||p_tenant_id::text||'/schemas/[a-f0-9]{64}[.]xsd$') or not exists(select 1 from storage.objects where bucket_id='shipment-schemas' and name=p_xsd_storage_object_key)) then raise exception 'OUTPUT_XSD_NOT_FOUND' using errcode='22023';end if;
 if p_publish then
  if jsonb_array_length(p_csv_columns)=0 and coalesce(p_xml_mapping->'root'->>'name','')='' then raise exception 'OUTPUT_PROFILE_HAS_NO_PUBLISHED_OUTPUT' using errcode='22023';end if;
  if coalesce(p_xml_mapping->'root'->>'name','')<>'' and (coalesce(p_xml_mapping->'root'->>'name','') !~ '^[A-Za-z_][A-Za-z0-9_.-]{0,119}$' or jsonb_typeof(p_xml_mapping->'root'->'children') is distinct from 'array' or p_xsd_storage_object_key is null) then raise exception 'XML_MAPPING_OR_XSD_NOT_CONFIGURED' using errcode='22023';end if;
 end if;
 if p_profile_id is null then select coalesce(max(version),0)+1 into v_version from public.tenant_output_profiles where tenant_id=p_tenant_id;insert into public.tenant_output_profiles(tenant_id,name,version,csv_columns,xml_mapping,xsd_storage_object_key,is_active,is_published,created_by,updated_by) values(p_tenant_id,trim(p_name),v_version,p_csv_columns,p_xml_mapping,p_xsd_storage_object_key,false,false,p_actor_user_id,p_actor_user_id) returning * into v_profile;
 else select * into v_profile from public.tenant_output_profiles where id=p_profile_id and tenant_id=p_tenant_id for update;if not found then raise exception 'OUTPUT_PROFILE_NOT_FOUND' using errcode='P0002';end if;v_version:=v_profile.version+1;update public.tenant_output_profiles set name=trim(p_name),version=v_version,csv_columns=p_csv_columns,xml_mapping=p_xml_mapping,xsd_storage_object_key=p_xsd_storage_object_key,is_active=false,is_published=false,updated_by=p_actor_user_id,updated_at=now() where id=p_profile_id and tenant_id=p_tenant_id returning * into v_profile;end if;
 if p_publish then update public.tenant_output_profiles set is_active=false where tenant_id=p_tenant_id and id<>v_profile.id and is_active=true;update public.tenant_output_profiles set is_active=true,is_published=true,updated_at=now() where id=v_profile.id and tenant_id=p_tenant_id returning * into v_profile;end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','output.profile_saved','tenant_output_profile',v_profile.id,jsonb_build_object('version',v_profile.version,'csv_column_count',jsonb_array_length(v_profile.csv_columns),'xml_mapping_configured',v_profile.xml_mapping<>'{}'::jsonb,'published',v_profile.is_published));
 return jsonb_build_object('id',v_profile.id,'name',v_profile.name,'version',v_profile.version,'csv_columns',v_profile.csv_columns,'xml_mapping',v_profile.xml_mapping,'xsd_storage_object_key',v_profile.xsd_storage_object_key,'is_active',v_profile.is_active,'is_published',v_profile.is_published);
end;$function$;
revoke all on function public.review_save_output_profile(uuid,uuid,uuid,text,jsonb,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.review_save_output_profile(uuid,uuid,uuid,text,jsonb,jsonb,text,boolean) to service_role;
