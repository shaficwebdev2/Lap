-- Phase 11: tenant onboarding, member invitations and verified invite activation.
create or replace function public.platform_create_tenant(p_actor_user_id uuid,p_owner_user_id uuid,p_name text,p_slug text) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_tenant public.tenants%rowtype;v_membership_id uuid;v_role_id uuid;
begin
 if p_actor_user_id is null or p_owner_user_id is null then raise exception 'PLATFORM_ACTOR_AND_OWNER_REQUIRED' using errcode='22023';end if;
 if p_name is null or length(trim(p_name)) not between 1 and 200 or p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then raise exception 'INVALID_TENANT_DETAILS' using errcode='22023';end if;
 if exists(select 1 from public.tenants where slug=p_slug) then raise exception 'TENANT_SLUG_ALREADY_EXISTS' using errcode='23505';end if;
 select id into v_role_id from public.roles where code='company_admin' and scope='tenant';if v_role_id is null then raise exception 'COMPANY_ADMIN_ROLE_MISSING' using errcode='55000';end if;
 insert into public.tenants(name,slug,status) values(trim(p_name),p_slug,'active') returning * into v_tenant;
 insert into public.tenant_memberships(tenant_id,user_id,status) values(v_tenant.id,p_owner_user_id,'invited') returning id into v_membership_id;
 insert into public.membership_roles(tenant_id,membership_id,role_id) values(v_tenant.id,v_membership_id,v_role_id);
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(v_tenant.id,p_actor_user_id,'platform_support','platform.tenant_created','tenant',v_tenant.id,jsonb_build_object('tenant_name',v_tenant.name,'slug',v_tenant.slug,'owner_user_id',p_owner_user_id));
 return jsonb_build_object('tenant_id',v_tenant.id,'name',v_tenant.name,'slug',v_tenant.slug,'owner_membership_id',v_membership_id,'status',v_tenant.status);
end;$function$;

create or replace function public.review_invite_tenant_member(p_tenant_id uuid,p_actor_user_id uuid,p_invited_user_id uuid,p_role_code text) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_membership public.tenant_memberships%rowtype;v_role_id uuid;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'users.manage') then raise exception 'TENANT_MEMBER_MANAGEMENT_PERMISSION_REQUIRED' using errcode='42501';end if;
 if p_invited_user_id is null or p_role_code not in ('document_officer','reviewer_approver','operations_manager','read_only_auditor') then raise exception 'INVALID_TENANT_MEMBER_ROLE' using errcode='22023';end if;
 select id into v_role_id from public.roles where code=p_role_code and scope='tenant';if v_role_id is null then raise exception 'TENANT_ROLE_NOT_FOUND' using errcode='P0002';end if;
 insert into public.tenant_memberships(tenant_id,user_id,status) values(p_tenant_id,p_invited_user_id,'invited') on conflict(tenant_id,user_id) do update set status=case when public.tenant_memberships.status='revoked' then 'invited' else public.tenant_memberships.status end returning * into v_membership;
 if v_membership.status<>'invited' then raise exception 'TENANT_MEMBER_NOT_INVITABLE' using errcode='23505';end if;
 delete from public.membership_roles where tenant_id=p_tenant_id and membership_id=v_membership.id;
 insert into public.membership_roles(tenant_id,membership_id,role_id) values(p_tenant_id,v_membership.id,v_role_id) on conflict do nothing;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','tenant.member_invited','tenant_membership',v_membership.id,jsonb_build_object('invited_user_id',p_invited_user_id,'role_code',p_role_code));
 return jsonb_build_object('membership_id',v_membership.id,'tenant_id',p_tenant_id,'user_id',p_invited_user_id,'status',v_membership.status,'role_code',p_role_code);
end;$function$;

create or replace function public.review_accept_pending_tenant_memberships(p_actor_user_id uuid) returns integer language plpgsql security definer set search_path='' as $function$
declare v_confirmed_at timestamptz;v_row record;v_count integer:=0;
begin
 if p_actor_user_id is null then raise exception 'INVITE_ACTOR_REQUIRED' using errcode='42501';end if;
 select email_confirmed_at into v_confirmed_at from auth.users where id=p_actor_user_id;
 if not found or v_confirmed_at is null then return 0;end if;
 for v_row in update public.tenant_memberships set status='active' where user_id=p_actor_user_id and status='invited' returning id,tenant_id loop
  v_count:=v_count+1;
  insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(v_row.tenant_id,p_actor_user_id,'user','tenant.invitation_accepted','tenant_membership',v_row.id,jsonb_build_object('activated_by_verified_email',true));
 end loop;
 return v_count;
end;$function$;

revoke all on function public.platform_create_tenant(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.review_invite_tenant_member(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.review_accept_pending_tenant_memberships(uuid) from public,anon,authenticated;
grant execute on function public.platform_create_tenant(uuid,uuid,text,text) to service_role;
grant execute on function public.review_invite_tenant_member(uuid,uuid,uuid,text) to service_role;
grant execute on function public.review_accept_pending_tenant_memberships(uuid) to service_role;
