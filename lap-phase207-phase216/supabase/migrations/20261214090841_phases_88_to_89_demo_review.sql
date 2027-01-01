-- Phases 88-89: demo review and append-only human decisions, separate from production shipments.
alter table public.platform_demo_processing_runs add column if not exists review_revision integer not null default 0 check (review_revision>=0);

create table if not exists public.platform_demo_field_decisions (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 demo_document_id uuid not null references public.platform_demo_documents(id) on delete restrict,
 processing_run_id uuid not null references public.platform_demo_processing_runs(id) on delete restrict,
 revision_number integer not null check (revision_number>0),
 field_name text not null check (field_name ~ '^[a-z][a-z0-9_.]{0,127}$'),
 decision_type text not null check (decision_type in ('confirmed','corrected','not_applicable')),
 value_json jsonb,
 reason text not null check (length(btrim(reason)) between 3 and 1000),
 source_page_number integer check (source_page_number is null or source_page_number>0),
 evidence_excerpt text check (evidence_excerpt is null or length(evidence_excerpt)<=2000),
 decided_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 constraint demo_field_decision_evidence_pair check ((source_page_number is null and evidence_excerpt is null) or (source_page_number is not null and evidence_excerpt is not null)),
 unique(processing_run_id,revision_number,field_name)
);
create index if not exists platform_demo_field_decisions_run_idx on public.platform_demo_field_decisions(processing_run_id,revision_number,field_name);
alter table public.platform_demo_field_decisions enable row level security;
revoke all on public.platform_demo_field_decisions from anon,authenticated;
grant select,insert on public.platform_demo_field_decisions to service_role;

create or replace function public.platform_record_demo_field_decision(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_demo_document_id uuid,p_processing_run_id uuid,
 p_expected_revision integer,p_field_name text,p_decision_type text,p_value_json jsonb,p_reason text,
 p_source_page_number integer default null,p_evidence_excerpt text default null
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_consent public.platform_prospect_consents%rowtype;v_run public.platform_demo_processing_runs%rowtype;v_document public.platform_demo_documents%rowtype;v_decision public.platform_demo_field_decisions%rowtype;v_field jsonb;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found or v_workspace.status<>'ready' or v_workspace.expires_at<=now() then raise exception 'DEMO_WORKSPACE_NOT_ACTIVE' using errcode='55000'; end if;
 select * into v_consent from public.platform_prospect_consents where id=v_workspace.consent_id and status='active' and (expires_at is null or expires_at>now()) for update;
 if not found or not (array['receive','store','process','display','retain']::text[] <@ v_consent.permitted_scopes) then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 select * into v_document from public.platform_demo_documents where id=p_demo_document_id and demo_workspace_id=p_demo_workspace_id for update;
 if not found or v_document.upload_status<>'clean' or v_document.scan_status<>'clean' then raise exception 'DEMO_DOCUMENT_NOT_CLEAN' using errcode='55000'; end if;
 select * into v_run from public.platform_demo_processing_runs where id=p_processing_run_id and demo_workspace_id=p_demo_workspace_id and demo_document_id=p_demo_document_id for update;
 if not found or v_run.status<>'needs_review' then raise exception 'DEMO_PROCESSING_RUN_NOT_REVIEWABLE' using errcode='55000'; end if;
 if p_expected_revision is null or p_expected_revision<>v_run.review_revision then raise exception 'DEMO_REVIEW_REVISION_CONFLICT' using errcode='40001'; end if;
 if p_field_name is null or p_field_name !~ '^[a-z][a-z0-9_.]{0,127}$' then raise exception 'INVALID_DEMO_FIELD_NAME' using errcode='22023'; end if;
 if p_decision_type is null or p_decision_type not in ('confirmed','corrected','not_applicable') then raise exception 'INVALID_DEMO_FIELD_DECISION' using errcode='22023'; end if;
 select field into v_field from jsonb_array_elements(coalesce(v_run.extraction_payload->'fields','[]'::jsonb)) as fields(field) where field->>'field_name'=p_field_name limit 1;
 if v_field is null then raise exception 'DEMO_FIELD_NOT_IN_EXTRACTION' using errcode='22023'; end if;
 if p_decision_type='confirmed' then p_value_json:=v_field->'value_json'; elsif p_decision_type='corrected' and p_value_json is null then raise exception 'DEMO_CORRECTED_VALUE_REQUIRED' using errcode='22023'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 3 and 1000 then raise exception 'DEMO_FIELD_DECISION_REASON_REQUIRED' using errcode='22023'; end if;
 if (p_source_page_number is null)<>(p_evidence_excerpt is null) or p_source_page_number is not null and p_source_page_number<1 or p_evidence_excerpt is not null and length(p_evidence_excerpt)>2000 then raise exception 'INVALID_DEMO_FIELD_EVIDENCE' using errcode='22023'; end if;
 if p_decision_type='not_applicable' then p_value_json:=null; end if;
 if p_value_json is not null and pg_column_size(p_value_json)>16384 then raise exception 'DEMO_FIELD_VALUE_TOO_LARGE' using errcode='22023'; end if;
 update public.platform_demo_processing_runs set review_revision=review_revision+1,updated_at=now() where id=v_run.id returning * into v_run;
 insert into public.platform_demo_field_decisions(demo_workspace_id,prospect_id,demo_document_id,processing_run_id,revision_number,field_name,decision_type,value_json,reason,source_page_number,evidence_excerpt,decided_by)
 values(p_demo_workspace_id,v_workspace.prospect_id,p_demo_document_id,p_processing_run_id,v_run.review_revision,p_field_name,p_decision_type,p_value_json,btrim(p_reason),p_source_page_number,nullif(btrim(p_evidence_excerpt),''),p_actor_user_id)
 returning * into v_decision;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,metadata)
 values(p_demo_workspace_id,v_workspace.prospect_id,p_actor_user_id,'field_decision_recorded',v_decision.id,jsonb_build_object('document_id',p_demo_document_id,'run_id',p_processing_run_id,'field_name',p_field_name,'decision_type',p_decision_type,'revision',v_run.review_revision));
 return to_jsonb(v_decision);
end;
$function$;

revoke all on function public.platform_record_demo_field_decision(uuid,uuid,uuid,uuid,integer,text,text,jsonb,text,integer,text) from public,anon,authenticated;
grant execute on function public.platform_record_demo_field_decision(uuid,uuid,uuid,uuid,integer,text,text,jsonb,text,integer,text) to service_role;
