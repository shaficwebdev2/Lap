-- The caller may inspect only its own platform permissions. The privileged
-- lookup remains encapsulated in app_private.has_platform_permission().
create or replace function public.user_has_platform_permission(p_user_id uuid,p_permission_code text)
returns boolean language plpgsql stable set search_path='' as $function$
begin
 if auth.uid() is null or auth.uid()<>p_user_id then return false; end if;
 return app_private.has_platform_permission(p_user_id,p_permission_code);
end;
$function$;
revoke all on function public.user_has_platform_permission(uuid,text) from public,anon;
grant execute on function public.user_has_platform_permission(uuid,text) to authenticated;
