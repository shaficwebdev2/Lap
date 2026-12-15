-- Phase 10: persist exact-identifier shipment proposals for explicit human acceptance.
create table if not exists public.shipment_reconciliation_proposals(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id) on delete cascade,
 proposal_hash text not null check(proposal_hash ~ '^[a-f0-9]{64}$'),status text not null default 'pending_review' check(status in ('pending_review','accepted','rejected')),
 matched_identifiers jsonb not null default '[]'::jsonb check(jsonb_typeof(matched_identifiers)='array'),
 conflicts jsonb not null default '[]'::jsonb check(jsonb_typeof(conflicts)='array'),
 created_by uuid references auth.users(id) on delete set null,created_at timestamptz not null default now(),
 accepted_by uuid references auth.users(id) on delete set null,accepted_at timestamptz,shipment_id uuid,
 unique(tenant_id,id),unique(tenant_id,proposal_hash),
 foreign key(tenant_id,shipment_id) references public.shipments(tenant_id,id)
);
create table if not exists public.shipment_reconciliation_proposal_documents(
 tenant_id uuid not null,proposal_id uuid not null,document_id uuid not null,created_at timestamptz not null default now(),
 primary key(tenant_id,proposal_id,document_id),
 foreign key(tenant_id,proposal_id) references public.shipment_reconciliation_proposals(tenant_id,id) on delete cascade,
 foreign key(tenant_id,document_id) references public.documents(tenant_id,id) on delete restrict
);
create index if not exists reconciliation_proposals_tenant_status_created_idx on public.shipment_reconciliation_proposals(tenant_id,status,created_at desc);
create index if not exists reconciliation_proposal_docs_document_idx on public.shipment_reconciliation_proposal_documents(tenant_id,document_id);
alter table public.conflicts add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.conflicts add constraint conflicts_details_object_check check(jsonb_typeof(details)='object');
alter table public.shipment_reconciliation_proposals enable row level security;
alter table public.shipment_reconciliation_proposal_documents enable row level security;
create policy reconciliation_proposals_member_read on public.shipment_reconciliation_proposals for select to authenticated using(app_private.is_active_tenant_member(tenant_id));
create policy reconciliation_proposal_documents_member_read on public.shipment_reconciliation_proposal_documents for select to authenticated using(app_private.is_active_tenant_member(tenant_id));
revoke all on public.shipment_reconciliation_proposals,public.shipment_reconciliation_proposal_documents from anon,authenticated;
grant select on public.shipment_reconciliation_proposals,public.shipment_reconciliation_proposal_documents to authenticated;
insert into public.permissions(code,description) values('reconciliation.run','Generate shipment matching proposals from exact document identifiers'),('reconciliation.accept','Accept or reject a proposed shipment grouping') on conflict(code) do nothing;
insert into public.role_permissions(role_id,permission_code) select r.id,'reconciliation.run' from public.roles r where r.scope='tenant' and r.code in ('company_admin','operations_manager','document_officer','reviewer_approver') on conflict do nothing;
insert into public.role_permissions(role_id,permission_code) select r.id,'reconciliation.accept' from public.roles r where r.scope='tenant' and r.code in ('company_admin','operations_manager','reviewer_approver') on conflict do nothing;

create or replace function public.review_create_reconciliation_proposals(p_tenant_id uuid,p_actor_user_id uuid,p_proposals jsonb) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal jsonb;v_doc text;v_doc_ids uuid[];v_count integer;v_id uuid;v_created integer:=0;v_existing integer:=0;v_results jsonb:='[]'::jsonb;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.run') then raise exception 'RECONCILIATION_RUN_PERMISSION_REQUIRED' using errcode='42501';end if;
 if jsonb_typeof(p_proposals) is distinct from 'array' then raise exception 'INVALID_RECONCILIATION_PROPOSALS' using errcode='22023';end if;
 if jsonb_array_length(p_proposals)>100 then raise exception 'RECONCILIATION_PROPOSAL_LIMIT_EXCEEDED' using errcode='22023';end if;
 for v_proposal in select value from jsonb_array_elements(p_proposals) loop
  if jsonb_typeof(v_proposal->'document_ids') is distinct from 'array' or jsonb_array_length(v_proposal->'document_ids') not between 2 and 100 or coalesce(v_proposal->>'proposal_hash','') !~ '^[a-f0-9]{64}$' or jsonb_typeof(v_proposal->'matched_identifiers') is distinct from 'array' or jsonb_typeof(v_proposal->'conflicts') is distinct from 'array' then raise exception 'INVALID_RECONCILIATION_PROPOSAL' using errcode='22023';end if;
  v_doc_ids:=array[]::uuid[];
  for v_doc in select jsonb_array_elements_text(v_proposal->'document_ids') loop
   if v_doc !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'INVALID_RECONCILIATION_DOCUMENT_ID' using errcode='22023';end if;
   v_doc_ids:=array_append(v_doc_ids,v_doc::uuid);
  end loop;
  select count(distinct id) into v_count from public.documents where tenant_id=p_tenant_id and id=any(v_doc_ids);
  if v_count<>cardinality(v_doc_ids) then raise exception 'RECONCILIATION_DOCUMENT_NOT_FOUND' using errcode='P0002';end if;
  if exists(select 1 from public.shipment_documents where tenant_id=p_tenant_id and document_id=any(v_doc_ids)) then raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';end if;
  insert into public.shipment_reconciliation_proposals(tenant_id,proposal_hash,matched_identifiers,conflicts,created_by)
  values(p_tenant_id,v_proposal->>'proposal_hash',v_proposal->'matched_identifiers',v_proposal->'conflicts',p_actor_user_id)
  on conflict(tenant_id,proposal_hash) do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.shipment_reconciliation_proposals where tenant_id=p_tenant_id and proposal_hash=v_proposal->>'proposal_hash';v_existing:=v_existing+1;
  else insert into public.shipment_reconciliation_proposal_documents(tenant_id,proposal_id,document_id) select p_tenant_id,v_id,unnest(v_doc_ids);v_created:=v_created+1;end if;
  v_results:=v_results||jsonb_build_array(jsonb_build_object('proposal_id',v_id,'proposal_hash',v_proposal->>'proposal_hash'));
 end loop;
 return jsonb_build_object('created_count',v_created,'existing_count',v_existing,'proposals',v_results);
end;$function$;

create or replace function public.review_accept_reconciliation_proposal(p_tenant_id uuid,p_proposal_id uuid,p_actor_user_id uuid) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_proposal public.shipment_reconciliation_proposals%rowtype;v_doc_ids uuid[];v_shipment_id uuid;v_hash text;v_conflict jsonb;v_candidates jsonb;v_severity text;v_field text;v_conflict_count integer:=0;
begin
 if p_actor_user_id is null or not app_private.has_tenant_permission(p_actor_user_id,p_tenant_id,'reconciliation.accept') then raise exception 'RECONCILIATION_ACCEPT_PERMISSION_REQUIRED' using errcode='42501';end if;
 select * into v_proposal from public.shipment_reconciliation_proposals where id=p_proposal_id and tenant_id=p_tenant_id for update;
 if not found then raise exception 'RECONCILIATION_PROPOSAL_NOT_FOUND' using errcode='P0002';end if;
 if v_proposal.status='accepted' and v_proposal.shipment_id is not null then return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_proposal.shipment_id,'already_accepted',true);end if;
 if v_proposal.status<>'pending_review' then raise exception 'RECONCILIATION_PROPOSAL_NOT_PENDING' using errcode='40001';end if;
 select array_agg(document_id order by document_id) into v_doc_ids from public.shipment_reconciliation_proposal_documents where tenant_id=p_tenant_id and proposal_id=p_proposal_id;
 if cardinality(v_doc_ids) not between 2 and 100 then raise exception 'RECONCILIATION_PROPOSAL_DOCUMENT_COUNT_INVALID' using errcode='22023';end if;
 if exists(select 1 from public.shipment_documents where tenant_id=p_tenant_id and document_id=any(v_doc_ids)) then raise exception 'RECONCILIATION_DOCUMENT_ALREADY_LINKED' using errcode='40001';end if;
 v_shipment_id:=gen_random_uuid();
 insert into public.shipments(id,tenant_id,display_reference,state,current_revision) values(v_shipment_id,p_tenant_id,'RECON-'||upper(substr(replace(v_shipment_id::text,'-',''),1,12)),'needs_review',1);
 v_hash:=encode(extensions.digest(convert_to('{}'::jsonb::text,'UTF8'),'sha256'),'hex');
 insert into public.shipment_revisions(tenant_id,shipment_id,revision_number,revision_hash,canonical_data,created_by) values(p_tenant_id,v_shipment_id,1,v_hash,'{}'::jsonb,p_actor_user_id);
 insert into public.shipment_documents(tenant_id,shipment_id,document_id,relationship) select p_tenant_id,v_shipment_id,unnest(v_doc_ids),'supporting';
 for v_conflict in select value from jsonb_array_elements(v_proposal.conflicts) loop
  v_field:=v_conflict->>'field_name';
  v_severity:=case when v_conflict->>'severity'='blocker' then 'blocker' when v_conflict->>'severity'='warning' then 'warning' else 'info' end;
  v_candidates:=v_conflict->'candidate_values';
  if v_field is not null and jsonb_typeof(v_candidates)='array' and jsonb_array_length(v_candidates)>1 then
   insert into public.conflicts(tenant_id,shipment_id,revision_number,field_name,severity,candidate_values,status,details) values(p_tenant_id,v_shipment_id,1,v_field,v_severity,v_candidates,'open',coalesce(v_conflict->'details','{}'::jsonb));v_conflict_count:=v_conflict_count+1;
  end if;
 end loop;
 update public.shipment_reconciliation_proposals set status='accepted',accepted_by=p_actor_user_id,accepted_at=now(),shipment_id=v_shipment_id where id=p_proposal_id and tenant_id=p_tenant_id;
 insert into public.audit_events(tenant_id,actor_user_id,actor_kind,action,object_type,object_id,metadata) values(p_tenant_id,p_actor_user_id,'user','reconciliation.proposal_accepted','shipment_reconciliation_proposal',p_proposal_id,jsonb_build_object('shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'proposal_hash',v_proposal.proposal_hash));
 return jsonb_build_object('proposal_id',p_proposal_id,'shipment_id',v_shipment_id,'document_count',cardinality(v_doc_ids),'conflict_count',v_conflict_count,'revision_number',1);
end;$function$;

revoke all on function public.review_create_reconciliation_proposals(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.review_create_reconciliation_proposals(uuid,uuid,jsonb) to service_role;
grant execute on function public.review_accept_reconciliation_proposal(uuid,uuid,uuid) to service_role;
