alter table public.integration_credentials add column if not exists refresh_lease_owner text;
alter table public.integration_credentials add column if not exists refresh_lease_until timestamptz;
create index if not exists integration_credentials_refresh_lease_idx on public.integration_credentials(refresh_lease_until) where refresh_lease_until is not null;
create or replace function public.claim_integration_credential_refresh(p_tenant_id uuid,p_integration_id uuid,p_worker_id text,p_lease_seconds integer default 30) returns boolean language plpgsql security definer set search_path='' as $function$
declare v_claimed boolean:=false;
begin
 if p_worker_id is null or length(p_worker_id) not between 1 and 128 or p_lease_seconds not between 10 and 120 then raise exception 'INVALID_REFRESH_LEASE_ARGUMENTS' using errcode='22023';end if;
 update public.integration_credentials set refresh_lease_owner=p_worker_id,refresh_lease_until=now()+make_interval(secs=>p_lease_seconds)
 where tenant_id=p_tenant_id and integration_id=p_integration_id and (refresh_lease_until is null or refresh_lease_until<now() or refresh_lease_owner=p_worker_id) returning true into v_claimed;
 return coalesce(v_claimed,false);
end;$function$;
create or replace function public.release_integration_credential_refresh(p_tenant_id uuid,p_integration_id uuid,p_worker_id text) returns boolean language plpgsql security definer set search_path='' as $function$
declare v_released boolean:=false;
begin
 update public.integration_credentials set refresh_lease_owner=null,refresh_lease_until=null where tenant_id=p_tenant_id and integration_id=p_integration_id and refresh_lease_owner=p_worker_id returning true into v_released;
 return coalesce(v_released,false);
end;$function$;
revoke all on function public.claim_integration_credential_refresh(uuid,uuid,text,integer) from public,anon,authenticated;
revoke all on function public.release_integration_credential_refresh(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_integration_credential_refresh(uuid,uuid,text,integer) to service_role;
grant execute on function public.release_integration_credential_refresh(uuid,uuid,text) to service_role;
