begin;
alter table public.inbound_events
 add constraint inbound_events_tenant_idempotency_key_uq unique (tenant_id,idempotency_key),
 add constraint inbound_events_provider_event_nonblank check (length(trim(provider_event_id)) > 0),
 add constraint inbound_events_idempotency_nonblank check (length(trim(idempotency_key)) > 0),
 add constraint inbound_events_correlation_nonblank check (length(trim(correlation_id)) > 0);
alter table public.source_messages
 add constraint source_messages_one_per_inbound_event_uq unique (tenant_id,inbound_event_id);
create unique index inbound_attachments_event_provider_attachment_uq
 on public.inbound_attachments(tenant_id,inbound_event_id,provider_attachment_id)
 where provider_attachment_id is not null;
commit;
