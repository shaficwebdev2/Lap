-- Phase 30: tenant-configured missing-information notification routes and leased outbox dispatch.
create table if not exists public.tenant_notification_routes(
 tenant_id uuid primary key references public.tenants(id) on delete cascade,
 channel text not null check(channel in ('email','whatsapp')),
 provider text not null check(provider in ('gmail','microsoft_graph','meta_whatsapp')),
 recipient text not null check(length(trim(recipient)) between 3 and 254),
 template_name text,
 template_language text,
 enabled boolean not null default false,
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now(),
 check(
  (channel='email' and provider in ('gmail','microsoft_graph') and template_name is null and template_language is null)
  or
  (channel='whatsapp' and provider='meta_whatsapp' and template_name is not null and template_name ~ '^[a-z0-9_]{1,128}$' and template_language is not null and template_language ~ '^[a-z]{2,3}(_[A-Z]{2})?$')
 )
);
alter table public.tenant_notification_routes enable row level security;
revoke all on public.tenant_notification_routes from anon,authenticated;

alter table public.outbox add column if not exists last_provider_message_id text;

create or replace function public.review_save_notification_route(
 p_tenant_id uuid,p_actor_user_id uuid,p_channel text,p_provider text,p_recipient text,
 p_template_name text,p_template_language text,p_enabled boolean
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_route public.tenant_notification_routes%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'integrations.manage') then
  raise exception 'INTEGRATION_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_channel is null or p_channel not in ('email','whatsapp') or p_provider is null or p_provider not in ('gmail','microsoft_graph','meta_whatsapp')
   or p_recipient is null or length(trim(p_recipient)) not between 3 and 254 or p_enabled is null then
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
 if p_enabled and not exists(select 1 from public.integrations i where i.tenant_id=p_tenant_id and i.provider=p_provider and i.channel=p_channel and i.status='active') then
  raise exception 'ACTIVE_NOTIFICATION_PROVIDER_INTEGRATION_REQUIRED' using errcode='55000';
 end if;
 insert into public.tenant_notification_routes(tenant_id,channel,provider,recipient,template_name,template_language,enabled,updated_by,updated_at)
 values(p_tenant_id,p_channel,p_provider,trim(p_recipient),p_template_name,p_template_language,p_enabled,p_actor_user_id,now())
 on conflict(tenant_id) do update set channel=excluded.channel,provider=excluded.provider,recipient=excluded.recipient,
 template_name=excluded.template_name,template_language=excluded.template_language,enabled=excluded.enabled,updated_by=excluded.updated_by,updated_at=now()
 returning * into v_route;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','notification.route_saved','tenant_notification_route',p_tenant_id,
 jsonb_build_object('channel',v_route.channel,'provider',v_route.provider,'recipient',v_route.recipient,'enabled',v_route.enabled,'template_name',v_route.template_name,'template_language',v_route.template_language));
 return jsonb_build_object('tenant_id',v_route.tenant_id,'channel',v_route.channel,'provider',v_route.provider,'recipient',v_route.recipient,
 'template_name',v_route.template_name,'template_language',v_route.template_language,'enabled',v_route.enabled,'updated_at',v_route.updated_at);
end;$function$;
revoke all on function public.review_save_notification_route(uuid,uuid,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.review_save_notification_route(uuid,uuid,text,text,text,text,text,boolean) to service_role;

create or replace function public.claim_notification_outbox(p_worker_id text,p_limit integer default 10,p_lease_seconds integer default 90)
returns table(event_id uuid,tenant_id uuid,event_type text,payload jsonb,correlation_id text,lease_token uuid,publish_attempts integer,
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
 select c.id,c.tenant_id,c.event_type,c.payload,c.correlation_id,c.lease_token,c.publish_attempts,
  r.channel,r.provider,r.recipient,r.template_name,r.template_language
 from claimed c join public.tenant_notification_routes r on r.tenant_id=c.tenant_id and r.enabled=true;
end;$function$;

create or replace function public.complete_notification_outbox(p_event_id uuid,p_lease_token uuid,p_provider_message_id text default null)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v_id uuid;
begin
 update public.outbox set published_at=now(),lease_token=null,lease_expires_at=null,last_error_code=null,
  last_provider_message_id=case when p_provider_message_id is null then null else left(p_provider_message_id,256) end
 where id=p_event_id and lease_token=p_lease_token and lease_expires_at>now() and published_at is null and dead_lettered_at is null
 returning id into v_id;
 return v_id is not null;
end;$function$;

create or replace function public.fail_notification_outbox(p_event_id uuid,p_lease_token uuid,p_error_code text,p_retry_seconds integer default 60)
returns text language plpgsql security definer set search_path='' as $function$
declare v_attempts integer;v_max integer;v_state text;
begin
 if p_error_code is null or p_error_code !~ '^[A-Z0-9_]{3,80}$' or p_retry_seconds is null or p_retry_seconds not between 10 and 86400 then raise exception 'INVALID_NOTIFICATION_OUTBOX_FAILURE' using errcode='22023';end if;
 select publish_attempts,max_attempts into v_attempts,v_max from public.outbox
 where id=p_event_id and lease_token=p_lease_token and lease_expires_at>now() and published_at is null and dead_lettered_at is null for update;
 if not found then return 'lease_lost';end if;
 if v_attempts>=v_max then
  update public.outbox set dead_lettered_at=now(),lease_token=null,lease_expires_at=null,last_error_code=p_error_code where id=p_event_id;
  v_state:='dead_letter';
 else
  update public.outbox set next_attempt_at=now()+make_interval(secs=>p_retry_seconds),lease_token=null,lease_expires_at=null,last_error_code=p_error_code where id=p_event_id;
  v_state:='retry_wait';
 end if;
 return v_state;
end;$function$;

revoke all on function public.claim_notification_outbox(text,integer,integer) from public,anon,authenticated;
revoke all on function public.complete_notification_outbox(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.fail_notification_outbox(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.claim_notification_outbox(text,integer,integer) to service_role;
grant execute on function public.complete_notification_outbox(uuid,uuid,text) to service_role;
grant execute on function public.fail_notification_outbox(uuid,uuid,text,integer) to service_role;
