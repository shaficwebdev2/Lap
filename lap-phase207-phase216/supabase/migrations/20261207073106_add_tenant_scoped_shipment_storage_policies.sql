-- Historical storage policies reconstructed from the live development
-- project's pg_policies definitions. Phase 50 removes ordinary DELETE access.
begin;

drop policy if exists "tenant members read shipment documents" on storage.objects;
create policy "tenant members read shipment documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'shipment-documents'
    and exists (
      select 1
      from public.tenant_memberships tm
      where tm.tenant_id::text = split_part(objects.name, '/', 1)
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    )
  );

drop policy if exists "tenant members upload shipment documents" on storage.objects;
create policy "tenant members upload shipment documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shipment-documents'
    and exists (
      select 1
      from public.tenant_memberships tm
      where tm.tenant_id::text = split_part(objects.name, '/', 1)
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    )
  );

drop policy if exists "tenant members update shipment documents" on storage.objects;
create policy "tenant members update shipment documents"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'shipment-documents'
    and exists (
      select 1
      from public.tenant_memberships tm
      where tm.tenant_id::text = split_part(objects.name, '/', 1)
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    )
  )
  with check (
    bucket_id = 'shipment-documents'
    and exists (
      select 1
      from public.tenant_memberships tm
      where tm.tenant_id::text = split_part(objects.name, '/', 1)
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    )
  );

drop policy if exists "tenant members delete shipment documents" on storage.objects;
create policy "tenant members delete shipment documents"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'shipment-documents'
    and exists (
      select 1
      from public.tenant_memberships tm
      where tm.tenant_id::text = split_part(objects.name, '/', 1)
        and tm.user_id = auth.uid()
        and tm.status = 'active'
    )
  );

commit;
