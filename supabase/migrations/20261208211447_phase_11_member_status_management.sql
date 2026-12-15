create or replace function public.review_change_tenant_member_status(p_tenant_id uuid,p_membership_id uuid,p_actor_user_id uuid,p_new_status text) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_member public.tenant_memberships%rowtype;v_is_admin boolean;v_active_admins integer;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'users.manage') then raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_new_status not in ('suspended','revoked') then raise exception 'INVALID_MEMBER_STATUS' using errcode='22023';end if;
 select * into v_member from public.tenant_memberships where id=p_membership_id and tenant_id=p_tenant_id for update;if not found then raise exception 'TENANT_MEMBERSHIP_NOT_FOUND' using errcode='P0002';end if;
 if v_member.user_id=p_actor_user_id then raise exception 'CANNOT_CHANGE_OWN_MEMBERSHIP_STATUS' using errcode='42501';end if;
 select exists(select 1 from public.membership_roles mr join public.roles r on r.id=mr.role_id where mr.tenant_id=p_tenant_id and mr.membership_id=p_membership_id and r.code='company_admin' and r.scope='tenant') into v_is_admin;
 if v_is_admin and v_member.status='active' then
  select count(*) into v_active_admins from public.tenant_memberships tm join public.membership_roles mr on mr.tenant_id=tm.tenant_id and mr.membership_id=tm.id join public.roles r on r.id=mr.role_id where tm.tenant_id=p_tenant_id and tm.status='active' and r.code='company_admin' and r.scope='tenant';
  if v_active_admins<=1 then raise exception 'LAST_ACTIVE_COMPANY_ADMIN_REQUIRED' using errcode='55000';end if;
 end if;
 update public.tenant_memberships set status=p_new_status where id=p_membership_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','tenant.member_status_changed','tenant_membership',p_membership_id,jsonb_build_object('user_id',v_member.user_id,'previous_status',v_member.status,'new_status',p_new_status));
 return jsonb_build_object('membership_id',p_membership_id,'status',p_new_status);
end;$function$;
revoke all on function public.review_change_tenant_member_status(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.review_change_tenant_member_status(uuid,uuid,uuid,text) to service_role;
