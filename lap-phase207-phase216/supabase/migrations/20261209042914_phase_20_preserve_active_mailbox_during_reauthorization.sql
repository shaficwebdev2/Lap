create or replace function public.oauth_reserve_integration(p_tenant_id uuid,p_actor_user_id uuid,p_provider text,p_external_account_ref text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_integration public.integrations%rowtype;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'integrations.manage') then raise exception 'INTEGRATION_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501'; end if;
 if p_provider not in ('gmail','microsoft_graph') or p_external_account_ref is null or length(trim(p_external_account_ref)) not between 3 and 254 then raise exception 'INVALID_INTEGRATION_ACCOUNT' using errcode='22023'; end if;
 insert into public.integrations(tenant_id,channel,provider,external_account_ref,status,config_version)
 values(p_tenant_id,'email',p_provider,lower(trim(p_external_account_ref)),'pending',1)
 on conflict(tenant_id,provider,channel,external_account_ref) where external_account_ref is not null
 do update set status=case when public.integrations.status='active' then 'active' else 'pending' end,config_version=public.integrations.config_version+1
 returning * into v_integration;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
 values(p_tenant_id,p_actor_user_id,'user','integration.oauth_reauthorization_started','integration',v_integration.id,
 jsonb_build_object('provider',p_provider,'external_account_ref',v_integration.external_account_ref,'previous_or_current_status',v_integration.status));
 return jsonb_build_object('integration_id',v_integration.id,'tenant_id',v_integration.tenant_id,'provider',v_integration.provider,'external_account_ref',v_integration.external_account_ref,'status',v_integration.status);
end;$function$;
revoke all on function public.oauth_reserve_integration(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.oauth_reserve_integration(uuid,uuid,text,text) to service_role;
