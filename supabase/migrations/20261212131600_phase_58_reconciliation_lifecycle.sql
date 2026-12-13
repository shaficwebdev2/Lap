-- Phase 58: auditable proposal lifecycle, reasoned rejection/reopening, and race-safe acceptance.
begin;

alter table public.shipment_reconciliation_proposals
  add column if not exists rejected_by uuid references auth.users(id) on delete set null,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejection_reason text,
  add column if not exists reopened_by uuid references auth.users(id) on delete set null,
  add column if not exists reopened_at timestamptz,
  add column if not exists lifecycle_version integer not null default 1;

alter table public.shipment_reconciliation_proposals
  add constraint reconciliation_proposal_lifecycle_version_check check(lifecycle_version > 0),
  add constraint reconciliation_proposal_rejection_reason_check check(rejection_reason is null or (length(btrim(rejection_reason)) between 10 and 1000));

create table if not exists public.reconciliation_proposal_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  proposal_id uuid not null,
  event_type text not null check(event_type in ('created','rejected','reopened','accepted')),
  from_status text,
  to_status text not null check(to_status in ('pending_review','rejected','accepted')),
  actor_user_id uuid references auth.users(id) on delete set null,
  reason text,
  lifecycle_version integer not null check(lifecycle_version > 0),
  metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
  created_at timestamptz not null default now(),
  foreign key(tenant_id,proposal_id) references public.shipment_reconciliation_proposals(tenant_id,id) on delete restrict,
  unique(tenant_id,proposal_id,lifecycle_version)
);
create index if not exists reconciliation_proposal_events_tenant_proposal_idx
  on public.reconciliation_proposal_lifecycle_events(tenant_id,proposal_id,created_at,id);
alter table public.reconciliation_proposal_lifecycle_events enable row level security;
create policy reconciliation_proposal_events_member_read on public.reconciliation_proposal_lifecycle_events
  for select to authenticated using(app_private.is_active_tenant_member(tenant_id));
revoke all on public.reconciliation_proposal_lifecycle_events from anon,authenticated;
grant select on public.reconciliation_proposal_lifecycle_events to authenticated;

create or replace function app_private.prevent_reconciliation_lifecycle_event_mutation()
returns trigger language plpgsql set search_path='' as $function$
begin
 raise exception 'RECONCILIATION_LIFECYCLE_EVENT_IMMUTABLE' using errcode='55000';
end;$function$;
revoke all on function app_private.prevent_reconciliation_lifecycle_event_mutation() from public,anon,authenticated;
create trigger reconciliation_proposal_lifecycle_events_immutable
 before update or delete on public.reconciliation_proposal_lifecycle_events
 for each row execute function app_private.prevent_reconciliation_lifecycle_event_mutation();

-- Record the original pending state for existing proposals without inventing an actor.
insert into public.reconciliation_proposal_lifecycle_events
 (tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,reason,lifecycle_version,metadata,created_at)
select p.tenant_id,p.id,'created',null,'pending_review',p.created_by,null,1,jsonb_build_object('backfilled',true),p.created_at
from public.shipment_reconciliation_proposals p
where p.lifecycle_version=1
  and not exists(select 1 from public.reconciliation_proposal_lifecycle_events e where e.tenant_id=p.tenant_id and e.proposal_id=p.id);

-- Existing terminal proposals get a second historical event; preserve their actual state.
update public.shipment_reconciliation_proposals p set lifecycle_version=2
where p.status in ('accepted','rejected') and p.lifecycle_version=1;
insert into public.reconciliation_proposal_lifecycle_events
 (tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,reason,lifecycle_version,metadata,created_at)
select p.tenant_id,p.id,p.status,'pending_review',p.status,
       case when p.status='accepted' then p.accepted_by else p.rejected_by end,
       p.rejection_reason,2,jsonb_build_object('backfilled',true),
       coalesce(p.accepted_at,p.rejected_at,p.created_at)
from public.shipment_reconciliation_proposals p
where p.status in ('accepted','rejected') and not exists(
 select 1 from public.reconciliation_proposal_lifecycle_events e
 where e.tenant_id=p.tenant_id and e.proposal_id=p.id and e.lifecycle_version=2
);

create or replace function app_private.record_reconciliation_proposal_created()
returns trigger language plpgsql security definer set search_path='' as $function$
begin
 insert into public.reconciliation_proposal_lifecycle_events(tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,lifecycle_version,metadata)
 values(new.tenant_id,new.id,'created',null,'pending_review',new.created_by,new.lifecycle_version,jsonb_build_object('backfilled',false));
 return new;
end;$function$;
revoke all on function app_private.record_reconciliation_proposal_created() from public,anon,authenticated;
create trigger reconciliation_proposal_created_event after insert on public.shipment_reconciliation_proposals
 for each row execute function app_private.record_reconciliation_proposal_created();

create or replace function app_private.guard_reconciliation_proposal_status_transition()
returns trigger language plpgsql set search_path='' as $function$
begin
 if new.status is distinct from old.status then
  if not ((old.status='pending_review' and new.status in ('accepted','rejected')) or (old.status='rejected' and new.status='pending_review')) then
   raise exception 'RECONCILIATION_PROPOSAL_INVALID_STATE_TRANSITION' using errcode='55000';
  end if;
  if new.lifecycle_version<>old.lifecycle_version+1 then
   raise exception 'RECONCILIATION_PROPOSAL_LIFECYCLE_VERSION_CONFLICT' using errcode='40001';
  end if;
 end if;
 return new;
end;$function$;
revoke all on function app_private.guard_reconciliation_proposal_status_transition() from public,anon,authenticated;
create trigger reconciliation_proposal_status_transition_guard before update of status on public.shipment_reconciliation_proposals
 for each row execute function app_private.guard_reconciliation_proposal_status_transition();

create or replace function public.review_reject_reconciliation_proposal(
 p_tenant_id uuid,p_proposal_id uuid,p_actor_user_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal public.shipment_reconciliation_proposals%rowtype;v_next integer;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.accept') then
  raise exception 'RECONCILIATION_ACCEPT_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_reason is null or length(btrim(p_reason)) not between 10 and 1000 then
  raise exception 'RECONCILIATION_REJECTION_REASON_REQUIRED' using errcode='22023';
 end if;
 select * into v_proposal from public.shipment_reconciliation_proposals
  where tenant_id=p_tenant_id and id=p_proposal_id for update;
 if not found then raise exception 'RECONCILIATION_PROPOSAL_NOT_FOUND' using errcode='P0002';end if;
 if v_proposal.status='rejected' then
  if v_proposal.rejection_reason=btrim(p_reason) then
   return jsonb_build_object('proposal_id',p_proposal_id,'status','rejected','already_rejected',true,'lifecycle_version',v_proposal.lifecycle_version);
  end if;
  raise exception 'RECONCILIATION_PROPOSAL_ALREADY_REJECTED' using errcode='40001';
 end if;
 if v_proposal.status<>'pending_review' then raise exception 'RECONCILIATION_PROPOSAL_NOT_PENDING' using errcode='40001';end if;
 v_next:=v_proposal.lifecycle_version+1;
 update public.shipment_reconciliation_proposals set status='rejected',rejected_by=p_actor_user_id,rejected_at=now(),rejection_reason=btrim(p_reason),lifecycle_version=v_next
  where tenant_id=p_tenant_id and id=p_proposal_id and status='pending_review';
 if not found then raise exception 'RECONCILIATION_PROPOSAL_STATE_CONFLICT' using errcode='40001';end if;
 insert into public.reconciliation_proposal_lifecycle_events(tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,reason,lifecycle_version)
  values(p_tenant_id,p_proposal_id,'rejected','pending_review','rejected',p_actor_user_id,btrim(p_reason),v_next);
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'user','reconciliation.proposal_rejected','shipment_reconciliation_proposal',p_proposal_id,btrim(p_reason),jsonb_build_object('lifecycle_version',v_next));
 return jsonb_build_object('proposal_id',p_proposal_id,'status','rejected','lifecycle_version',v_next);
end;$function$;

create or replace function public.review_reopen_reconciliation_proposal(
 p_tenant_id uuid,p_proposal_id uuid,p_actor_user_id uuid,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal public.shipment_reconciliation_proposals%rowtype;v_next integer;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.accept') then
  raise exception 'RECONCILIATION_ACCEPT_PERMISSION_REQUIRED' using errcode='42501';
 end if;
 if p_reason is null or length(btrim(p_reason)) not between 10 and 1000 then
  raise exception 'RECONCILIATION_REOPEN_REASON_REQUIRED' using errcode='22023';
 end if;
 select * into v_proposal from public.shipment_reconciliation_proposals
  where tenant_id=p_tenant_id and id=p_proposal_id for update;
 if not found then raise exception 'RECONCILIATION_PROPOSAL_NOT_FOUND' using errcode='P0002';end if;
 if v_proposal.status='pending_review' then
  return jsonb_build_object('proposal_id',p_proposal_id,'status','pending_review','already_open',true,'lifecycle_version',v_proposal.lifecycle_version);
 end if;
 if v_proposal.status='accepted' or v_proposal.shipment_id is not null then
  raise exception 'RECONCILIATION_ACCEPTED_PROPOSAL_CANNOT_REOPEN' using errcode='40001';
 end if;
 if v_proposal.status<>'rejected' then raise exception 'RECONCILIATION_PROPOSAL_NOT_REJECTED' using errcode='40001';end if;
 v_next:=v_proposal.lifecycle_version+1;
 update public.shipment_reconciliation_proposals set status='pending_review',reopened_by=p_actor_user_id,reopened_at=now(),lifecycle_version=v_next
  where tenant_id=p_tenant_id and id=p_proposal_id and status='rejected' and shipment_id is null;
 if not found then raise exception 'RECONCILIATION_PROPOSAL_STATE_CONFLICT' using errcode='40001';end if;
 insert into public.reconciliation_proposal_lifecycle_events(tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,reason,lifecycle_version)
  values(p_tenant_id,p_proposal_id,'reopened','rejected','pending_review',p_actor_user_id,btrim(p_reason),v_next);
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,metadata)
  values(p_tenant_id,p_actor_user_id,'user','reconciliation.proposal_reopened','shipment_reconciliation_proposal',p_proposal_id,btrim(p_reason),jsonb_build_object('lifecycle_version',v_next));
 return jsonb_build_object('proposal_id',p_proposal_id,'status','pending_review','lifecycle_version',v_next);
end;$function$;

-- Replace acceptance to record its lifecycle transition. The Phase 57 source freshness
-- verifier and transaction-scoped document locks remain mandatory before linking.
create or replace function public.review_accept_reconciliation_proposal(p_tenant_id uuid,p_proposal_id uuid,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal public.shipment_reconciliation_proposals%rowtype;v_doc_ids uuid[];v_doc uuid;v_doc_type text;v_shipment_id uuid;v_hash text;v_conflict jsonb;v_candidates jsonb;v_severity text;v_field text;v_conflict_count integer:=0;v_next integer;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.accept') then raise exception 'RECONCILIATION_ACCEPT_PERMISSION_REQUIRED' using errcode='42501';end if;
 select * into v_proposal from public.shipment_reconciliation_proposals where id=p_proposal_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'RECONCILIATION_PROPOSAL_NOT_FOUND' using errcode='P0002';end if;
 if v_proposal.status='accepted' and v_proposal.shipment_id is not null then return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_proposal.shipment_id,'already_accepted',true,'lifecycle_version',v_proposal.lifecycle_version);end if;
 if v_proposal.status<>'pending_review' then raise exception 'RECONCILIATION_PROPOSAL_NOT_PENDING' using errcode='40001';end if;
 select array_agg(document_id order by document_id) into v_doc_ids from public.shipment_reconciliation_proposal_documents where tenant_id=p_tenant_id and proposal_id=p_proposal_id;
 if coalesce(cardinality(v_doc_ids),0) not between 2 and 100 then raise exception 'RECONCILIATION_PROPOSAL_DOCUMENT_COUNT_INVALID' using errcode='22023';end if;
 if not app_private.reconciliation_source_snapshot_is_current(p_tenant_id,v_proposal.source_snapshot,v_doc_ids) then raise exception 'RECONCILIATION_SOURCE_SNAPSHOT_STALE' using errcode='40001';end if;
 -- Lock every non-manifest source in stable order before checking links or creating a shipment.
 for v_doc in select d.id from public.documents d where d.tenant_id=p_tenant_id and d.id=any(v_doc_ids) and d.document_type<>'cargo_manifest' order by d.id loop
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant_id::text||':'||v_doc::text,0));
 end loop;
 if exists(select 1 from public.shipment_documents sd join public.documents d on d.tenant_id=sd.tenant_id and d.id=sd.document_id where sd.tenant_id=p_tenant_id and sd.document_id=any(v_doc_ids) and d.document_type<>'cargo_manifest') then
  raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';
 end if;
 v_shipment_id:=gen_random_uuid();
 insert into public.shipments(id,tenant_id,display_reference,state,current_revision) values(v_shipment_id,p_tenant_id,'RECON-'||upper(substr(replace(v_shipment_id::text,'-',''),1,12)),'needs_review',1);
 v_hash:=encode(extensions.digest(convert_to('{}'::jsonb::text,'UTF8'),'sha256'),'hex');
 insert into public.shipment_revisions(tenant_id,shipment_id,revision_number,revision_hash,canonical_data,created_by) values(p_tenant_id,v_shipment_id,1,v_hash,'{}'::jsonb,p_actor_user_id);
 insert into public.shipment_documents(tenant_id,shipment_id,document_id,relationship) select p_tenant_id,v_shipment_id,unnest(v_doc_ids),'supporting';
 for v_conflict in select value from jsonb_array_elements(v_proposal.conflicts) loop
  v_field:=v_conflict->>'field_name';v_severity:=case when v_conflict->>'severity'='blocker' then 'blocker' when v_conflict->>'severity'='warning' then 'warning' else 'info' end;v_candidates:=v_conflict->'candidate_values';
  if v_field is not null and jsonb_typeof(v_candidates)='array' and jsonb_array_length(v_candidates)>1 then
   insert into public.conflicts(tenant_id,shipment_id,revision_number,field_name,severity,candidate_values,status,details) values(p_tenant_id,v_shipment_id,1,v_field,v_severity,v_candidates,'open',coalesce(v_conflict->'details','{}'::jsonb));v_conflict_count:=v_conflict_count+1;
  end if;
 end loop;
 v_next:=v_proposal.lifecycle_version+1;
 update public.shipment_reconciliation_proposals set status='accepted',accepted_by=p_actor_user_id,accepted_at=now(),shipment_id=v_shipment_id,lifecycle_version=v_next where id=p_proposal_id and tenant_id=p_tenant_id and status='pending_review';
 if not found then raise exception 'RECONCILIATION_PROPOSAL_STATE_CONFLICT' using errcode='40001';end if;
 insert into public.reconciliation_proposal_lifecycle_events(tenant_id,proposal_id,event_type,from_status,to_status,actor_user_id,lifecycle_version,metadata)
  values(p_tenant_id,p_proposal_id,'accepted','pending_review','accepted',p_actor_user_id,v_next,jsonb_build_object('shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count));
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata)
  values(p_tenant_id,p_actor_user_id,'user','reconciliation.proposal_accepted','shipment_reconciliation_proposal',p_proposal_id,jsonb_build_object('shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'proposal_hash',v_proposal.proposal_hash,'lifecycle_version',v_next));
 return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'revision_number',1,'lifecycle_version',v_next);
end;$function$;

revoke all on function public.review_reject_reconciliation_proposal(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.review_reopen_reconciliation_proposal(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_reject_reconciliation_proposal(uuid,uuid,uuid,text) to service_role;
grant execute on function public.review_reopen_reconciliation_proposal(uuid,uuid,uuid,text) to service_role;
grant execute on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) to service_role;

commit;
