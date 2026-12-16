create table if not exists public.oauth_authorization_states(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete cascade,
 actor_user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null check(provider in ('gmail','microsoft_graph')),
 state_hash text not null unique check(state_hash ~ '^[a-f0-9]{64}$'),
 pkce_verifier_ciphertext text not null,
 pkce_verifier_nonce text not null,
 pkce_verifier_auth_tag text not null,
 key_version integer not null default 1 check(key_version=1),
 redirect_uri text not null check(length(redirect_uri) between 1 and 500),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 check(expires_at>created_at),
 check(consumed_at is null or consumed_at>=created_at)
);
create index if not exists oauth_authorization_states_expiry_idx on public.oauth_authorization_states(expires_at) where consumed_at is null;
alter table public.oauth_authorization_states enable row level security;
revoke all on public.oauth_authorization_states from anon,authenticated;

create unique index if not exists integrations_tenant_provider_channel_account_uidx
on public.integrations(tenant_id,provider,channel,external_account_ref) where external_account_ref is not null;

create or replace function public.consume_oauth_authorization_state(p_provider text,p_state_hash text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_state public.oauth_authorization_states%rowtype;
begin
 if p_provider not in ('gmail','microsoft_graph') or p_state_hash !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_OAUTH_STATE' using errcode='22023'; end if;
 update public.oauth_authorization_states set consumed_at=now()
 where provider=p_provider and state_hash=p_state_hash and consumed_at is null and expires_at>now()
 returning * into v_state;
 if not found then raise exception 'OAUTH_STATE_INVALID_EXPIRED_OR_USED' using errcode='55000'; end if;
 return jsonb_build_object('id',v_state.id,'tenant_id',v_state.tenant_id,'actor_user_id',v_state.actor_user_id,'provider',v_state.provider,
 'state_hash',v_state.state_hash,'pkce_verifier_ciphertext',v_state.pkce_verifier_ciphertext,'pkce_verifier_nonce',v_state.pkce_verifier_nonce,
 'pkce_verifier_auth_tag',v_state.pkce_verifier_auth_tag,'key_version',v_state.key_version,'redirect_uri',v_state.redirect_uri);
end;$function$;

create or replace function public.oauth_reserve_integration(p_tenant_id uuid,p_actor_user_id uuid,p_provider text,p_external_account_ref text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_integration public.integrations%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'integrations.manage') then raise exception 'INTEGRATION_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if p_provider not in ('gmail','microsoft_graph') or p_external_account_ref is null or length(trim(p_external_account_ref)) not between 3 and 254 then raise exception 'INVALID_INTEGRATION_ACCOUNT' using errcode='22023'; end if;
 insert into public.integrations(tenant_id,channel,provider,external_account_ref,status,config_version)
 values(p_tenant_id,'email',p_provider,lower(trim(p_external_account_ref)),'pending',1)
 on conflict(tenant_id,provider,channel,external_account_ref) where external_account_ref is not null
 do update set status='pending',config_version=public.integrations.config_version+1
 returning * into v_integration;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','integration.oauth_authorized','integration',v_integration.id,
 jsonb_build_object('provider',p_provider,'external_account_ref',v_integration.external_account_ref,'status','pending_credentials'));
 return jsonb_build_object('integration_id',v_integration.id,'tenant_id',v_integration.tenant_id,'provider',v_integration.provider,'external_account_ref',v_integration.external_account_ref,'status',v_integration.status);
end;$function$;

create or replace function public.oauth_activate_integration(p_tenant_id uuid,p_integration_id uuid,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v_integration public.integrations%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'integrations.manage') then raise exception 'INTEGRATION_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501'; end if;
 select * into v_integration from public.integrations where id=p_integration_id and tenant_id=p_tenant_id and provider in ('gmail','microsoft_graph') and channel='email' for update;
 if not found then raise exception 'INTEGRATION_NOT_FOUND' using errcode='P0002'; end if;
 if not exists(select 1 from public.integration_credentials where tenant_id=p_tenant_id and integration_id=p_integration_id)
   or v_integration.secret_ref is distinct from ('supabase-encrypted:'||p_integration_id::text) then raise exception 'INTEGRATION_CREDENTIALS_NOT_SAVED' using errcode='55000'; end if;
 update public.integrations set status='active' where id=p_integration_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','integration.activated','integration',p_integration_id,jsonb_build_object('provider',v_integration.provider,'external_account_ref',v_integration.external_account_ref));
 return true;
end;$function$;

revoke all on function public.consume_oauth_authorization_state(text,text) from public,anon,authenticated;
revoke all on function public.oauth_reserve_integration(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.oauth_activate_integration(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.consume_oauth_authorization_state(text,text) to service_role;
grant execute on function public.oauth_reserve_integration(uuid,uuid,text,text) to service_role;
grant execute on function public.oauth_activate_integration(uuid,uuid,uuid) to service_role;
