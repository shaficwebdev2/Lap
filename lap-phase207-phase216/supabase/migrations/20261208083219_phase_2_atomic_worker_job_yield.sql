-- Atomically release a live lease and either requeue or dead-letter it when
-- its bounded cooperative-yield attempt budget is exhausted.
create or replace function public.yield_processing_job(p_job_id uuid,p_worker_id text,p_delay_seconds integer default 2)
returns text
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_status text;
begin
  if p_job_id is null or length(trim(coalesce(p_worker_id,'')))<3 then raise exception 'INVALID_JOB_YIELD_OWNER' using errcode='22023'; end if;
  if p_delay_seconds<1 or p_delay_seconds>300 then raise exception 'INVALID_JOB_YIELD_DELAY' using errcode='22023'; end if;
  update public.jobs set
    status=case when attempts>=max_attempts then 'dead_letter' else 'retry_wait' end,
    last_error_code=case when attempts>=max_attempts then 'MAX_SYNC_YIELDS_REACHED' else last_error_code end,
    lease_owner=null,lease_expires_at=null,
    available_at=now()+make_interval(secs=>p_delay_seconds),updated_at=now()
  where id=p_job_id and status='leased' and lease_owner=trim(p_worker_id) and lease_expires_at>now()
  returning status into v_status;
  return v_status;
end;
$function$;
revoke all on function public.yield_processing_job(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.yield_processing_job(uuid,text,integer) to service_role;
