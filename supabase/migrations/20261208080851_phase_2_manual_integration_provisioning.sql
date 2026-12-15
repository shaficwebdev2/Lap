-- A tenant gets exactly one system-managed manual upload integration.
create unique index if not exists integrations_one_manual_per_tenant_uidx
  on public.integrations(tenant_id)
  where provider='manual' and channel='manual';

create or replace function public.ensure_manual_upload_integration(p_tenant_id uuid)
returns uuid
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_integration_id uuid; v_status text;
begin
  if p_tenant_id is null then raise exception 'TENANT_ID_REQUIRED' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text,0));
  select id,status into v_integration_id,v_status from public.integrations
    where tenant_id=p_tenant_id and provider='manual' and channel='manual' for update;
  if v_integration_id is not null then
    if v_status<>'active' then raise exception 'MANUAL_INTEGRATION_DISABLED' using errcode='55000'; end if;
    return v_integration_id;
  end if;
  insert into public.integrations(tenant_id,channel,provider,status,config_version)
    values(p_tenant_id,'manual','manual','active',1)
    returning id into v_integration_id;
  return v_integration_id;
end;
$function$;
revoke all on function public.ensure_manual_upload_integration(uuid) from public,anon,authenticated;
grant execute on function public.ensure_manual_upload_integration(uuid) to service_role;
