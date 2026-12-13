-- Phase 31: bind each tenant notification route to one exact integration account.
alter table public.tenant_notification_routes add column if not exists integration_id uuid;
update public.tenant_notification_routes r set integration_id=(
 select i.id from public.integrations i where i.tenant_id=r.tenant_id and i.provider=r.provider and i.channel=r.channel
 order by (i.status='active') desc,i.created_at desc limit 1
) where r.integration_id is null;
do $block$ begin
 if exists(select 1 from public.tenant_notification_routes where integration_id is null) then
  raise exception 'NOTIFICATION_ROUTE_INTEGRATION_BACKFILL_REQUIRED';
 end if;
end $block$;
alter table public.tenant_notification_routes alter column integration_id set not null;
do $block$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.tenant_notification_routes'::regclass and conname='tenant_notification_routes_integration_id_fkey') then
  alter table public.tenant_notification_routes add constraint tenant_notification_routes_integration_id_fkey foreign key(integration_id) references public.integrations(id) on delete cascade;
 end if;
end $block$;
create index if not exists tenant_notification_routes_integration_id_idx on public.tenant_notification_routes(integration_id);

drop function if exists public.review_save_notification_route(uuid,uuid,text,text,text,text,text,boolean);
create function public.review_save_notification_route(
 p_tenant_id uuid,p_actor_user_id uuid,p_integration_id uuid,p_channel text,p_provider text,p_recipient text,
 p_template_name text,p_template_language text,p_enabled boolean
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_route public.tenant_notification_routes%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'integrations.manage') then
  raise exception 'INTEGRATION_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_integration_id is null or p_channel is null or p_channel not in ('email','whatsapp') or p_provider is null
   or p_provider not in ('gmail','microsoft_graph','meta_whatsapp') or p_recipient is null
   or length(trim(p_recipient)) not between 3 and 254 or p_enabled is null then
  raise exception 'INVALID_NOTIFICATION_ROUTE' using errcode='22023';
 end if;
 if p_channel='email' then
  if p_provider not in ('gmail','microsoft_graph') or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_template_name is not null or p_template_language is not null then raise exception 'INVALID_EMAIL_NOTIFICATION_ROUTE' using errcode='22023';end if;
 elsif p_provider<>'meta_whatsapp' or p_recipient !~ '^[1-9][0-9]{7,14}$'
   or p_template_name is null or p_template_name !~ '^[a-z0-9_]{1,128}$'
   or p_template_language is null or p_template_language !~ '^[a-z]{2,3}(_[A-Z]{2})?$' then
  raise exception 'INVALID_WHATSAPP_NOTIFICATION_ROUTE' using errcode='22023';
 end if;
 if not exists(select 1 from public.integrations i where i.id=p_integration_id and i.tenant_id=p_tenant_id and i.provider=p_provider and i.channel=p_channel and i.status='active') then
  raise exception 'ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED' using errcode='55000';
 end if;
 insert into public.tenant_notification_routes(tenant_id,integration_id,channel,provider,recipient,template_name,template_language,enabled,updated_by,updated_at)
 values(p_tenant_id,p_integration_id,p_channel,p_provider,trim(p_recipient),p_template_name,p_template_language,p_enabled,p_actor_user_id,now())
 on conflict(tenant_id) do update set integration_id=excluded.integration_id,channel=excluded.channel,provider=excluded.provider,
 recipient=excluded.recipient,template_name=excluded.template_name,template_language=excluded.template_language,
 enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now() returning * into v_route;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','notification.route_saved','tenant_notification_route',p_tenant_id,
 jsonb_build_object('integration_id',v_route.integration_id,'channel',v_route.channel,'provider',v_route.provider,'recipient',v_route.recipient,'enabled',v_route.enabled,'template_name',v_route.template_name,'template_language',v_route.template_language));
 return jsonb_build_object('tenant_id',v_route.tenant_id,'integration_id',v_route.integration_id,'channel',v_route.channel,'provider',v_route.provider,
 'recipient',v_route.recipient,'template_name',v_route.template_name,'template_language',v_route.template_language,'enabled',v_route.enabled,'updated_at',v_route.updated_at);
end;$function$;
revoke all on function public.review_save_notification_route(uuid,uuid,uuid,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.review_save_notification_route(uuid,uuid,uuid,text,text,text,text,text,boolean) to service_role;

drop function if exists public.claim_notification_outbox(text,integer,integer);
create function public.claim_notification_outbox(p_worker_id text,p_limit integer default 10,p_lease_seconds integer default 90)
returns table(event_id uuid,tenant_id uuid,integration_id uuid,event_type text,payload jsonb,correlation_id text,lease_token uuid,publish_attempts integer,
 channel text,provider text,recipient text,template_name text,template_language text)
language plpgsql security definer set search_path='' as $function$
begin
 if p_worker_id is null or length(p_worker_id) not between 1 and 128 or p_limit is null or p_limit not between 1 and 50 or p_lease_seconds is null or p_lease_seconds not between 30 and 300 then
  raise exception 'INVALID_NOTIFICATION_OUTBOX_CLAIM_ARGUMENTS' using errcode='22023';
 end if;
 return query
 with candidates as (
  select o.id from public.outbox o
  join public.tenant_notification_routes r on r.tenant_id=o.tenant_id and r.enabled=true
  where o.event_type='shipment.missing_information_requested' and o.published_at is null and o.dead_lettered_at is null
   and o.available_at<=now() and o.next_attempt_at<=now() and (o.lease_expires_at is null or o.lease_expires_at<now())
  order by o.available_at,o.created_at
  for update of o skip locked limit p_limit
 ), claimed as (
  update public.outbox o set lease_token=gen_random_uuid(),lease_expires_at=now()+make_interval(secs=>p_lease_seconds),
   publish_attempts=o.publish_attempts+1,last_attempt_at=now()
  from candidates c where o.id=c.id
  returning o.id,o.tenant_id,o.event_type,o.payload,o.correlation_id,o.lease_token,o.publish_attempts
 )
 select c.id,c.tenant_id,r.integration_id,c.event_type,c.payload,c.correlation_id,c.lease_token,c.publish_attempts,
  r.channel,r.provider,r.recipient,r.template_name,r.template_language
 from claimed c join public.tenant_notification_routes r on r.tenant_id=c.tenant_id and r.enabled=true;
end;$function$;
revoke all on function public.claim_notification_outbox(text,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_notification_outbox(text,integer,integer) to service_role;
