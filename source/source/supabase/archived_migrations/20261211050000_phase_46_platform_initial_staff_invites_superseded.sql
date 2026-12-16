-- Phase 46: platform-admin creation of initial tenant staff memberships.
-- The platform operator remains outside the tenant; invitations use Supabase
-- Auth's secure email flow and activate only after email verification.
create or replace function public.platform_invite_tenant_member(
 p_tenant_id uuid,p_actor_user_id uuid,p_invited_user_id uuid,p_role_code text,p_reason text
) returns jsonb language plpgsql security definer set search_path=''
as $function$
declare v_membership public.tenant_memberships%rowtype;v_role_id uuid;
begin
 if p_tenant_id is null or p_actor_user_id is null or p_invited_user_id is null then raise exception 'PLATFORM_MEMBER_INVITATION_ARGUMENTS_REQUIRED' using errcode='22023';end if;
 perform 1 from public.tenants where id=p_tenant_id and status='active' for update;
 if not found then raise exception 'ACTIVE_TENANT_REQUIRED' using errcode='55000';end if;
 if not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501';end if;
 if p_role_code is null or p_role_code not in ('company_admin','document_officer','reviewer_approver','operations_manager','read_only_auditor') then raise exception 'INVALID_TENANT_MEMBER_ROLE' using errcode='22023';end if;
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'PLATFORM_CHANGE_REASON_REQUIRED' using errcode='22023';end if;
 select id into v_role_id from public.roles where code=p_role_code and scope='tenant';if v_role_id is null then raise exception 'TENANT_ROLE_NOT_FOUND' using errcode='P0002';end if;
 insert into public.tenant_memberships(tenant_id,user_id,status) values(p_tenant_id,p_invited_user_id,'invited')
 on conflict(tenant_id,user_id) do update set status=case when public.tenant_memberships.status='revoked' then 'invited' else public.tenant_memberships.status end returning * into v_membership;
 if v_membership.status<>'invited' then raise exception 'TENANT_MEMBER_NOT_INVITABLE' using errcode='23505';end if;
 delete from public.membership_roles where tenant_id=p_tenant_id and membership_id=v_membership.id;
 insert into public.membership_roles(tenant_id,membership_id,role_id) values(p_tenant_id,v_membership.id,v_role_id) on conflict do nothing;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
 values(p_tenant_id,p_actor_user_id,'platform_support','platform.tenant_member_invited','tenant_membership',v_membership.id,trim(p_reason),
  jsonb_build_object('invited_user_id',p_invited_user_id,'role_code',p_role_code));
 return jsonb_build_object('membership_id',v_membership.id,'tenant_id',p_tenant_id,'user_id',p_invited_user_id,'status',v_membership.status,'role_code',p_role_code);
end;
$function$;
revoke all on function public.platform_invite_tenant_member(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.platform_invite_tenant_member(uuid,uuid,uuid,text,text) to service_role;
