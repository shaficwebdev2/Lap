create index if not exists audit_events_tenant_created_id_idx
 on public.audit_events(tenant_id,created_at desc,id desc);
create index if not exists audit_events_tenant_actor_created_idx
 on public.audit_events(tenant_id,actor_user_id,created_at desc)
 where actor_user_id is not null;

create or replace function public.review_record_audit_access(
 p_tenant_id uuid,p_actor_user_id uuid,p_action text,p_filters jsonb,p_result_count integer,p_export_format text default null
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_event public.audit_events%rowtype;
begin
 if p_tenant_id is null or p_actor_user_id is null
   or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'audit.read') then
  raise exception 'AUDIT_READ_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_action not in ('search','export') then raise exception 'INVALID_AUDIT_ACCESS_ACTION' using errcode='22023'; end if;
 if p_filters is null or jsonb_typeof(p_filters)<>'object' or pg_column_size(p_filters)>4096
   or p_result_count is null or p_result_count<0 or p_result_count>5000 then
  raise exception 'INVALID_AUDIT_ACCESS_METADATA' using errcode='22023';
 end if;
 if p_action='export' and p_export_format not in ('csv','pdf') then
  raise exception 'INVALID_AUDIT_EXPORT_FORMAT' using errcode='22023';
 end if;
 if p_action='search' and p_export_format is not null then
  raise exception 'UNEXPECTED_AUDIT_EXPORT_FORMAT' using errcode='22023';
 end if;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,metadata)
 values(p_tenant_id,p_actor_user_id,'user',case when p_action='search' then 'audit.searched' else 'audit.exported' end,
  'audit_event',jsonb_build_object('filters',p_filters,'result_count',p_result_count,'export_format',p_export_format))
 returning * into v_event;
 return jsonb_build_object('event_id',v_event.id,'action',v_event.action,'created_at',v_event.created_at);
end;
$function$;
revoke all on function public.review_record_audit_access(uuid,uuid,text,jsonb,integer,text) from public,anon,authenticated;
grant execute on function public.review_record_audit_access(uuid,uuid,text,jsonb,integer,text) to service_role;
