-- Allow long mailbox history backfills to yield cooperatively over multiple
-- short worker leases. Failures still count against the bounded 20 attempts.
create or replace function public.register_integration_sync_request(
  p_tenant_id uuid,p_integration_id uuid,p_provider text,p_notification_key text,p_payload jsonb
)
returns table(request_id uuid,job_id uuid,duplicate boolean)
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_config_version integer; v_request_id uuid; v_job_id uuid; v_existing_payload jsonb;
begin
  if p_tenant_id is null or p_integration_id is null then raise exception 'SYNC_TENANT_AND_INTEGRATION_REQUIRED' using errcode='22023'; end if;
  if p_provider not in ('gmail','microsoft_graph') then raise exception 'SYNC_PROVIDER_UNSUPPORTED' using errcode='22023'; end if;
  if length(trim(coalesce(p_notification_key,'')))<1 or length(p_notification_key)>512 then raise exception 'SYNC_NOTIFICATION_KEY_INVALID' using errcode='22023'; end if;
  if p_payload is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'SYNC_PAYLOAD_INVALID' using errcode='22023'; end if;
  select i.config_version into v_config_version from public.integrations i
    where i.id=p_integration_id and i.tenant_id=p_tenant_id and i.provider=p_provider and i.channel='email' and i.status='active' for share;
  if not found then raise exception 'ACTIVE_EMAIL_INTEGRATION_NOT_FOUND' using errcode='23503'; end if;
  insert into public.integration_sync_requests(tenant_id,integration_id,provider,notification_key,payload)
    values(p_tenant_id,p_integration_id,p_provider,trim(p_notification_key),p_payload)
    on conflict(tenant_id,integration_id,notification_key) do nothing returning id into v_request_id;
  if v_request_id is null then
    select r.id,r.payload into v_request_id,v_existing_payload from public.integration_sync_requests r
      where r.tenant_id=p_tenant_id and r.integration_id=p_integration_id and r.notification_key=trim(p_notification_key);
    if v_existing_payload is distinct from p_payload then raise exception 'SYNC_IDEMPOTENCY_PAYLOAD_MISMATCH' using errcode='23505'; end if;
    select j.id into v_job_id from public.jobs j where j.tenant_id=p_tenant_id
      and j.entity_type='integration_sync_request' and j.entity_id=v_request_id and j.stage='integration_sync';
    if v_job_id is null then raise exception 'SYNC_JOB_NOT_FOUND' using errcode='23505'; end if;
    return query select v_request_id,v_job_id,true; return;
  end if;
  insert into public.jobs(tenant_id,entity_type,entity_id,stage,input_version,config_version,idempotency_key,status,attempts,max_attempts,available_at)
    values(p_tenant_id,'integration_sync_request',v_request_id,'integration_sync',1,v_config_version,
      'integration_sync_request:'||v_request_id::text||':integration_sync:i1:c'||v_config_version::text,'queued',0,20,now())
    returning id into v_job_id;
  return query select v_request_id,v_job_id,false;
end;
$function$;
revoke all on function public.register_integration_sync_request(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.register_integration_sync_request(uuid,uuid,text,text,jsonb) to service_role;
