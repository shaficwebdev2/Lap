-- Enforce tenant-first, document-versioned, content-addressed object keys.
create or replace function public.mark_inbound_attachment_stored(
  p_tenant_id uuid,
  p_attachment_id uuid,
  p_storage_object_key text,
  p_sha256_hex text,
  p_actual_size_bytes bigint,
  p_detected_media_type text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_row public.inbound_attachments%rowtype;
begin
  if p_tenant_id is null or p_attachment_id is null or p_storage_object_key is null
    or p_sha256_hex is null or p_sha256_hex !~ '^[a-f0-9]{64}$'
    or p_storage_object_key !~ ('^'||p_tenant_id::text||'/[0-9a-fA-F-]{36}/v[1-9][0-9]*/'||p_sha256_hex||'\.(pdf|jpg|jpeg|png|tif|tiff|webp|csv|xml)$')
    or p_actual_size_bytes is null or p_actual_size_bytes <= 0
    or length(coalesce(p_detected_media_type,''))=0 then
    raise exception 'INVALID_STORED_ATTACHMENT_METADATA' using errcode='22023';
  end if;
  select * into v_row from public.inbound_attachments
    where tenant_id=p_tenant_id and id=p_attachment_id for update;
  if not found then raise exception 'ATTACHMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_row.storage_object_key is not null then
    if v_row.storage_object_key=p_storage_object_key and v_row.sha256_hex=p_sha256_hex
      and v_row.actual_size_bytes=p_actual_size_bytes and v_row.detected_media_type=p_detected_media_type then return true; end if;
    raise exception 'ATTACHMENT_STORAGE_IMMUTABILITY_CONFLICT' using errcode='23505';
  end if;
  if v_row.status not in ('registered','stored') then raise exception 'ATTACHMENT_NOT_STORABLE' using errcode='23514'; end if;
  update public.inbound_attachments set storage_bucket='shipment-documents',storage_object_key=p_storage_object_key,
    sha256_hex=p_sha256_hex,actual_size_bytes=p_actual_size_bytes,detected_media_type=p_detected_media_type,status='stored'
    where tenant_id=p_tenant_id and id=p_attachment_id;
  return true;
end;
$$;
revoke all on function public.mark_inbound_attachment_stored(uuid,uuid,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.mark_inbound_attachment_stored(uuid,uuid,text,text,bigint,text) to service_role;
