-- Permit an exact manual-upload retry to recover a prior dead-lettered upload
-- job, but only after every attachment is confirmed stored.
create or replace function public.complete_manual_upload_intake(p_tenant_id uuid,p_event_id uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_job_id uuid; v_job_status text; v_attachment_count integer; v_pending_count integer;
begin
  if p_tenant_id is null or p_event_id is null then raise exception 'TENANT_AND_EVENT_REQUIRED' using errcode='22023'; end if;
  if not exists(select 1 from public.inbound_events e where e.id=p_event_id and e.tenant_id=p_tenant_id and e.provider='manual') then raise exception 'MANUAL_EVENT_NOT_FOUND' using errcode='P0002'; end if;
  select count(*),count(*) filter(where a.status<>'stored' or a.storage_object_key is null)
    into v_attachment_count,v_pending_count from public.inbound_attachments a
    where a.tenant_id=p_tenant_id and a.inbound_event_id=p_event_id;
  if v_attachment_count<1 or v_pending_count>0 then raise exception 'MANUAL_ATTACHMENTS_NOT_FULLY_STORED' using errcode='23514'; end if;
  select j.id,j.status into v_job_id,v_job_status from public.jobs j
    where j.tenant_id=p_tenant_id and j.entity_type='inbound_event' and j.entity_id=p_event_id and j.stage='attachment_ingest';
  if v_job_id is null then raise exception 'MANUAL_INTAKE_JOB_NOT_FOUND' using errcode='P0002'; end if;
  if v_job_status='succeeded' then return true; end if;
  update public.jobs set status='succeeded',lease_owner=null,lease_expires_at=null,updated_at=now()
    where id=v_job_id and status in ('queued','retry_wait','dead_letter');
  return found;
end;
$function$;
revoke all on function public.complete_manual_upload_intake(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_manual_upload_intake(uuid,uuid) to service_role;
