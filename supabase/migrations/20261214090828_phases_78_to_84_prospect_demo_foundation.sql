-- Phases 78-80: platform-admin prospect CRM foundation.
-- Prospect records are platform-level sales data, not production tenants.
create table if not exists public.platform_prospects (
  id uuid primary key default gen_random_uuid(),
  company_name text not null check (length(btrim(company_name)) between 2 and 200),
  location text check (location is null or length(location) <= 200),
  business_email text check (business_email is null or length(business_email) <= 254),
  business_phone text check (business_phone is null or length(business_phone) <= 40),
  contact_name text check (contact_name is null or length(contact_name) <= 160),
  contact_role text check (contact_role is null or length(contact_role) <= 120),
  lead_source text check (lead_source is null or length(lead_source) <= 120),
  first_contact_at timestamptz,
  assigned_to uuid references auth.users(id) on delete restrict,
  follow_up_at timestamptz,
  pipeline_status text not null default 'lead' check (pipeline_status in (
    'lead','contacted','permission_requested','permission_granted','demo_preparing',
    'processing','results_ready','presented','follow_up','converted','closed'
  )),
  closed_reason text check (closed_reason is null or length(closed_reason) <= 500),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  converted_tenant_id uuid references public.tenants(id) on delete restrict,
  constraint platform_prospect_converted_consistency check (
    (pipeline_status = 'converted' and converted_tenant_id is not null)
    or (pipeline_status <> 'converted' and converted_tenant_id is null)
  )
);
create index if not exists platform_prospects_status_updated_idx on public.platform_prospects(pipeline_status, updated_at desc, id desc);
create index if not exists platform_prospects_follow_up_idx on public.platform_prospects(follow_up_at) where follow_up_at is not null and pipeline_status not in ('converted','closed');
create index if not exists platform_prospects_assigned_idx on public.platform_prospects(assigned_to, updated_at desc);

create table if not exists public.platform_prospect_notes (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists platform_prospect_notes_order_idx on public.platform_prospect_notes(prospect_id, created_at desc, id desc);

create table if not exists public.platform_prospect_events (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in ('created','updated','status_changed','note_added','assigned','follow_up_changed','consent_recorded','consent_withdrawn','demo_workspace_created')),
  previous_status text,
  new_status text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists platform_prospect_events_order_idx on public.platform_prospect_events(prospect_id, created_at desc, id desc);

alter table public.platform_prospects enable row level security;
alter table public.platform_prospect_notes enable row level security;
alter table public.platform_prospect_events enable row level security;
revoke all on public.platform_prospects, public.platform_prospect_notes, public.platform_prospect_events from anon, authenticated;
grant select, insert, update on public.platform_prospects to service_role;
grant select, insert on public.platform_prospect_notes to service_role;
grant select, insert on public.platform_prospect_events to service_role;

create or replace function public.platform_create_prospect(
  p_actor_user_id uuid, p_company_name text, p_location text default null,
  p_business_email text default null, p_business_phone text default null,
  p_contact_name text default null, p_contact_role text default null,
  p_lead_source text default null, p_first_contact_at timestamptz default null,
  p_assigned_to uuid default null, p_follow_up_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_row public.platform_prospects%rowtype;
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  if p_company_name is null or length(btrim(p_company_name)) not between 2 and 200 then raise exception 'INVALID_PROSPECT_COMPANY_NAME' using errcode='22023'; end if;
  if p_business_email is not null and p_business_email !~* '^[A-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'INVALID_PROSPECT_EMAIL' using errcode='22023'; end if;
  if p_assigned_to is not null and not exists(select 1 from auth.users where id=p_assigned_to) then raise exception 'INVALID_PROSPECT_ASSIGNEE' using errcode='22023'; end if;
  insert into public.platform_prospects(company_name,location,business_email,business_phone,contact_name,contact_role,lead_source,first_contact_at,assigned_to,follow_up_at,created_by,updated_by)
  values(btrim(p_company_name),nullif(btrim(p_location),''),nullif(lower(btrim(p_business_email)),''),nullif(btrim(p_business_phone),''),nullif(btrim(p_contact_name),''),nullif(btrim(p_contact_role),''),nullif(btrim(p_lead_source),''),p_first_contact_at,p_assigned_to,p_follow_up_at,p_actor_user_id,p_actor_user_id)
  returning * into v_row;
  insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,metadata)
  values(v_row.id,p_actor_user_id,'created',jsonb_build_object('pipeline_status','lead'));
  return to_jsonb(v_row);
end;
$function$;

create or replace function public.platform_update_prospect(
  p_actor_user_id uuid, p_prospect_id uuid, p_company_name text default null,
  p_location text default null, p_business_email text default null,
  p_business_phone text default null, p_contact_name text default null,
  p_contact_role text default null, p_lead_source text default null,
  p_first_contact_at timestamptz default null, p_assigned_to uuid default null,
  p_follow_up_at timestamptz default null, p_pipeline_status text default null,
  p_closed_reason text default null, p_clear_follow_up boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_row public.platform_prospects%rowtype; v_old_status text; v_event text := 'updated';
begin
  if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
  select * into v_row from public.platform_prospects where id=p_prospect_id for update;
  if not found then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
  v_old_status:=v_row.pipeline_status;
  if p_pipeline_status is not null and p_pipeline_status not in ('lead','contacted','permission_requested','permission_granted','demo_preparing','processing','results_ready','presented','follow_up','closed') then
    raise exception 'INVALID_PROSPECT_STATUS' using errcode='22023';
  end if;
  if p_pipeline_status='converted' then raise exception 'PROSPECT_CONVERSION_REQUIRES_CONVERSION_WORKFLOW' using errcode='55000'; end if;
  if p_pipeline_status is not null and p_pipeline_status<>v_old_status and not (
    (v_old_status='lead' and p_pipeline_status in ('contacted','closed')) or
    (v_old_status='contacted' and p_pipeline_status in ('permission_requested','follow_up','closed')) or
    (v_old_status='permission_requested' and p_pipeline_status in ('permission_granted','follow_up','closed')) or
    (v_old_status='permission_granted' and p_pipeline_status in ('demo_preparing','follow_up','closed')) or
    (v_old_status='demo_preparing' and p_pipeline_status in ('processing','results_ready','follow_up','closed')) or
    (v_old_status='processing' and p_pipeline_status in ('results_ready','follow_up','closed')) or
    (v_old_status='results_ready' and p_pipeline_status in ('presented','follow_up','closed')) or
    (v_old_status='presented' and p_pipeline_status in ('follow_up','closed')) or
    (v_old_status='follow_up' and p_pipeline_status in ('contacted','permission_requested','permission_granted','demo_preparing','presented','closed'))
  ) then raise exception 'INVALID_PROSPECT_STATUS_TRANSITION' using errcode='55000'; end if;
  if p_pipeline_status='closed' and length(trim(coalesce(p_closed_reason,''))) not between 3 and 500 then raise exception 'PROSPECT_CLOSURE_REASON_REQUIRED' using errcode='22023'; end if;
  if p_assigned_to is not null and not exists(select 1 from auth.users where id=p_assigned_to) then raise exception 'INVALID_PROSPECT_ASSIGNEE' using errcode='22023'; end if;
  if p_business_email is not null and p_business_email <> '' and p_business_email !~* '^[A-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'INVALID_PROSPECT_EMAIL' using errcode='22023'; end if;
  update public.platform_prospects set
    company_name=coalesce(nullif(btrim(p_company_name),''),company_name),
    location=case when p_location is null then location else nullif(btrim(p_location),'') end,
    business_email=case when p_business_email is null then business_email else nullif(lower(btrim(p_business_email)),'') end,
    business_phone=case when p_business_phone is null then business_phone else nullif(btrim(p_business_phone),'') end,
    contact_name=case when p_contact_name is null then contact_name else nullif(btrim(p_contact_name),'') end,
    contact_role=case when p_contact_role is null then contact_role else nullif(btrim(p_contact_role),'') end,
    lead_source=case when p_lead_source is null then lead_source else nullif(btrim(p_lead_source),'') end,
    first_contact_at=coalesce(p_first_contact_at,first_contact_at),
    assigned_to=case when p_assigned_to is null then assigned_to else p_assigned_to end,
    follow_up_at=case when p_clear_follow_up then null when p_follow_up_at is not null then p_follow_up_at else follow_up_at end,
    pipeline_status=coalesce(p_pipeline_status,pipeline_status),
    closed_reason=case when p_pipeline_status='closed' then nullif(btrim(p_closed_reason),'') when p_pipeline_status is not null then null else closed_reason end,
    updated_by=p_actor_user_id,updated_at=now()
  where id=p_prospect_id returning * into v_row;
  if v_row.pipeline_status<>v_old_status then v_event:='status_changed';
  elsif p_assigned_to is not null then v_event:='assigned';
  elsif p_follow_up_at is not null or p_clear_follow_up then v_event:='follow_up_changed'; end if;
  insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,previous_status,new_status,metadata)
  values(v_row.id,p_actor_user_id,v_event,v_old_status,v_row.pipeline_status,jsonb_build_object('assigned',p_assigned_to is not null,'follow_up_changed',p_follow_up_at is not null or p_clear_follow_up));
  return to_jsonb(v_row);
end;
$function$;

create or replace function public.platform_add_prospect_note(p_actor_user_id uuid,p_prospect_id uuid,p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare v_note public.platform_prospect_notes%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_body is null or length(btrim(p_body)) not between 1 and 4000 then raise exception 'INVALID_PROSPECT_NOTE' using errcode='22023'; end if;
 if not exists(select 1 from public.platform_prospects where id=p_prospect_id) then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
 insert into public.platform_prospect_notes(prospect_id,body,created_by) values(p_prospect_id,btrim(p_body),p_actor_user_id) returning * into v_note;
 insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,metadata) values(p_prospect_id,p_actor_user_id,'note_added',jsonb_build_object('note_id',v_note.id));
 return to_jsonb(v_note);
end;
$function$;

revoke all on function public.platform_create_prospect(uuid,text,text,text,text,text,text,text,timestamptz,uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.platform_update_prospect(uuid,uuid,text,text,text,text,text,text,text,timestamptz,uuid,timestamptz,text,text,boolean) from public, anon, authenticated;
revoke all on function public.platform_add_prospect_note(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.platform_create_prospect(uuid,text,text,text,text,text,text,text,timestamptz,uuid,timestamptz) to service_role;
grant execute on function public.platform_update_prospect(uuid,uuid,text,text,text,text,text,text,text,timestamptz,uuid,timestamptz,text,text,boolean) to service_role;
grant execute on function public.platform_add_prospect_note(uuid,uuid,text) to service_role;

create or replace function public.platform_list_prospects(
  p_query text default null,p_status text default null,p_limit integer default 25,
  p_before_created_at timestamptz default null,p_before_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare v_rows jsonb; v_has_more boolean;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'INVALID_PROSPECT_PAGE_SIZE' using errcode='22023'; end if;
 if p_query is not null and length(p_query)>100 then raise exception 'INVALID_PROSPECT_QUERY' using errcode='22023'; end if;
 if p_status is not null and p_status not in ('lead','contacted','permission_requested','permission_granted','demo_preparing','processing','results_ready','presented','follow_up','converted','closed') then raise exception 'INVALID_PROSPECT_STATUS' using errcode='22023'; end if;
 with filtered as (
   select p.*, (select c.id from public.platform_prospect_consents c where c.prospect_id=p.id and c.status='active' and (c.expires_at is null or c.expires_at>now()) order by c.granted_at desc limit 1) as active_consent_id,
     (select w.id from public.platform_demo_workspaces w where w.prospect_id=p.id and w.status in ('provisioning','ready') and w.expires_at>now() order by w.created_at desc limit 1) as active_demo_workspace_id,
     (select w.status from public.platform_demo_workspaces w where w.prospect_id=p.id and w.status in ('provisioning','ready') and w.expires_at>now() order by w.created_at desc limit 1) as active_demo_workspace_status
   from public.platform_prospects p
   where (p_status is null or p.pipeline_status=p_status)
     and (nullif(btrim(p_query),'') is null or position(lower(btrim(p_query)) in lower(p.company_name))>0
       or position(lower(btrim(p_query)) in lower(coalesce(p.business_email,'')))>0
       or position(lower(btrim(p_query)) in lower(coalesce(p.contact_name,'')))>0)
     and (p_before_created_at is null or (p.created_at,p.id)<(p_before_created_at,p_before_id))
   order by p.created_at desc,p.id desc limit p_limit+1
 ), page as (select * from filtered order by created_at desc,id desc limit p_limit)
 select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb), (select count(*)>p_limit from filtered)
 into v_rows,v_has_more from page;
 return jsonb_build_object('items',v_rows,'has_more',coalesce(v_has_more,false));
end;
$function$;
revoke all on function public.platform_list_prospects(text,text,integer,timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.platform_list_prospects(text,text,integer,timestamptz,uuid) to service_role;

-- Phase 81: explicit, versioned prospect consent. No processing without this record.
create table if not exists public.platform_prospect_consents (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
  status text not null default 'active' check (status in ('active','withdrawn','expired')),
  grantor_name text not null check (length(btrim(grantor_name)) between 2 and 160),
  grantor_role text not null check (length(btrim(grantor_role)) between 2 and 120),
  authority_confirmed boolean not null check (authority_confirmed = true),
  consent_method text not null check (consent_method in ('written','email','recorded_call','in_person')),
  consent_text_version text not null check (length(btrim(consent_text_version)) between 1 and 80),
  consent_text_snapshot text not null check (length(btrim(consent_text_snapshot)) between 20 and 4000),
  purpose_description text not null check (length(btrim(purpose_description)) between 10 and 500),
  permitted_scopes text[] not null,
  evidence_reference text check (evidence_reference is null or length(evidence_reference)<=500),
  granted_at timestamptz not null,
  expires_at timestamptz,
  withdrawn_at timestamptz,
  withdrawal_reason text check (withdrawal_reason is null or length(withdrawal_reason)<=500),
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint prospect_consent_scopes_valid check (
    cardinality(permitted_scopes)>0 and permitted_scopes <@ array['receive','store','process','display','export','retain']::text[]
  ),
  constraint prospect_consent_expiry_valid check (expires_at is null or expires_at>granted_at),
  constraint prospect_consent_withdrawal_consistent check (
    (status='withdrawn' and withdrawn_at is not null and withdrawal_reason is not null)
    or (status<>'withdrawn' and withdrawn_at is null)
  )
);
create unique index if not exists one_active_prospect_consent_idx on public.platform_prospect_consents(prospect_id) where status='active';
create index if not exists prospect_consents_expiry_idx on public.platform_prospect_consents(expires_at) where status='active' and expires_at is not null;

-- Phase 82: a demo workspace has no tenant_id by design. Its UUID is its security boundary.
create table if not exists public.platform_demo_workspaces (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
  consent_id uuid not null references public.platform_prospect_consents(id) on delete restrict,
  status text not null default 'provisioning' check (status in ('provisioning','ready','paused','expired','closed')),
  storage_prefix text not null unique,
  processing_profile_version text not null default 'demo-v1' check (length(processing_profile_version) between 1 and 80),
  expires_at timestamptz not null,
  legal_hold boolean not null default false,
  closed_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint demo_workspace_prefix_matches_id check (storage_prefix = 'demos/'||id::text||'/'),
  constraint demo_workspace_close_consistency check ((status='closed' and closed_at is not null) or (status<>'closed' and closed_at is null))
);
create index if not exists platform_demo_workspaces_prospect_idx on public.platform_demo_workspaces(prospect_id,created_at desc);
create index if not exists platform_demo_workspaces_expiry_idx on public.platform_demo_workspaces(expires_at) where status in ('provisioning','ready','paused') and legal_hold=false;

alter table public.platform_prospect_consents enable row level security;
alter table public.platform_demo_workspaces enable row level security;
revoke all on public.platform_prospect_consents, public.platform_demo_workspaces from anon, authenticated;
grant select,insert,update on public.platform_prospect_consents to service_role;
grant select,insert,update on public.platform_demo_workspaces to service_role;

create or replace function public.platform_record_prospect_consent(
 p_actor_user_id uuid,p_prospect_id uuid,p_grantor_name text,p_grantor_role text,
 p_consent_method text,p_consent_text_version text,p_consent_text_snapshot text,
 p_purpose_description text,p_permitted_scopes text[],p_evidence_reference text,
 p_granted_at timestamptz,p_expires_at timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_consent public.platform_prospect_consents%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 perform 1 from public.platform_prospects where id=p_prospect_id for update;
 if not found then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
 if p_grantor_name is null or length(btrim(p_grantor_name)) not between 2 and 160 or p_grantor_role is null or length(btrim(p_grantor_role)) not between 2 and 120 then raise exception 'PROSPECT_CONSENT_GRANTOR_REQUIRED' using errcode='22023'; end if;
 if p_consent_method is null or p_consent_method not in ('written','email','recorded_call','in_person') then raise exception 'INVALID_PROSPECT_CONSENT_METHOD' using errcode='22023'; end if;
 if p_consent_text_version is null or length(btrim(p_consent_text_version)) not between 1 and 80 or p_consent_text_snapshot is null or length(btrim(p_consent_text_snapshot)) not between 20 and 4000 then raise exception 'PROSPECT_CONSENT_TEXT_REQUIRED' using errcode='22023'; end if;
 if p_purpose_description is null or length(btrim(p_purpose_description)) not between 10 and 500 then raise exception 'PROSPECT_CONSENT_PURPOSE_REQUIRED' using errcode='22023'; end if;
 if p_permitted_scopes is null or cardinality(p_permitted_scopes)=0 or array_position(p_permitted_scopes,null) is not null or cardinality(p_permitted_scopes)<>(select count(distinct scope) from unnest(p_permitted_scopes) as scopes(scope)) or not p_permitted_scopes <@ array['receive','store','process','display','export','retain']::text[] then raise exception 'INVALID_PROSPECT_CONSENT_SCOPES' using errcode='22023'; end if;
 if not (array['receive','store','process','display','retain']::text[] <@ p_permitted_scopes) then raise exception 'PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING' using errcode='22023'; end if;
 if p_granted_at is null or p_granted_at>now()+interval '5 minutes' or (p_expires_at is not null and p_expires_at<=p_granted_at) then raise exception 'INVALID_PROSPECT_CONSENT_DATES' using errcode='22023'; end if;
 if p_expires_at is not null and p_expires_at<=now() then raise exception 'PROSPECT_CONSENT_ALREADY_EXPIRED' using errcode='22023'; end if;
 if exists(select 1 from public.platform_prospect_consents where prospect_id=p_prospect_id and status='active') then raise exception 'ACTIVE_PROSPECT_CONSENT_ALREADY_EXISTS' using errcode='23505'; end if;
 insert into public.platform_prospect_consents(prospect_id,grantor_name,grantor_role,authority_confirmed,consent_method,consent_text_version,consent_text_snapshot,purpose_description,permitted_scopes,evidence_reference,granted_at,expires_at,recorded_by)
 values(p_prospect_id,btrim(p_grantor_name),btrim(p_grantor_role),true,p_consent_method,btrim(p_consent_text_version),btrim(p_consent_text_snapshot),btrim(p_purpose_description),p_permitted_scopes,nullif(btrim(p_evidence_reference),''),p_granted_at,p_expires_at,p_actor_user_id)
 returning * into v_consent;
 update public.platform_prospects set pipeline_status='permission_granted',updated_by=p_actor_user_id,updated_at=now() where id=p_prospect_id and pipeline_status in ('lead','contacted','permission_requested','follow_up');
 insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,metadata)
 values(p_prospect_id,p_actor_user_id,'consent_recorded',jsonb_build_object('consent_id',v_consent.id,'consent_version',v_consent.consent_text_version,'scopes',v_consent.permitted_scopes,'method',v_consent.consent_method));
 return to_jsonb(v_consent);
end;
$function$;

create or replace function public.platform_create_demo_workspace(
 p_actor_user_id uuid,p_prospect_id uuid,p_expires_at timestamptz,p_processing_profile_version text default 'demo-v1'
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_consent public.platform_prospect_consents%rowtype; v_workspace public.platform_demo_workspaces%rowtype; v_prospect public.platform_prospects%rowtype; v_workspace_id uuid:=gen_random_uuid();
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_prospect from public.platform_prospects where id=p_prospect_id for update;
 if not found then raise exception 'PROSPECT_NOT_FOUND' using errcode='P0002'; end if;
 select * into v_consent from public.platform_prospect_consents where prospect_id=p_prospect_id and status='active' and (expires_at is null or expires_at>now()) order by granted_at desc limit 1 for update;
 if not found then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 if not (array['receive','store','process','display','retain']::text[] <@ v_consent.permitted_scopes) then raise exception 'PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING' using errcode='55000'; end if;
 if p_expires_at is null or p_expires_at<=now() or p_expires_at>now()+interval '90 days' or (v_consent.expires_at is not null and p_expires_at>v_consent.expires_at) then raise exception 'INVALID_DEMO_EXPIRY' using errcode='22023'; end if;
 if p_processing_profile_version is null or length(btrim(p_processing_profile_version)) not between 1 and 80 then raise exception 'INVALID_DEMO_PROCESSING_PROFILE' using errcode='22023'; end if;
 insert into public.platform_demo_workspaces(id,prospect_id,consent_id,storage_prefix,expires_at,processing_profile_version,created_by)
 values(v_workspace_id,p_prospect_id,v_consent.id,'demos/'||v_workspace_id::text||'/',p_expires_at,btrim(p_processing_profile_version),p_actor_user_id)
 returning * into v_workspace;
 update public.platform_prospects set pipeline_status='demo_preparing',updated_by=p_actor_user_id,updated_at=now()
 where id=p_prospect_id and pipeline_status in ('permission_granted','follow_up');
 insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,metadata)
 values(p_prospect_id,p_actor_user_id,'demo_workspace_created',jsonb_build_object('demo_workspace_id',v_workspace.id,'expires_at',v_workspace.expires_at,'consent_id',v_consent.id));
 return to_jsonb(v_workspace);
end;
$function$;

create or replace function public.platform_withdraw_prospect_consent(p_actor_user_id uuid,p_consent_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_consent public.platform_prospect_consents%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 3 and 500 then raise exception 'PROSPECT_CONSENT_WITHDRAWAL_REASON_REQUIRED' using errcode='22023'; end if;
 select * into v_consent from public.platform_prospect_consents where id=p_consent_id for update;
 if not found then raise exception 'PROSPECT_CONSENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_consent.status<>'active' then raise exception 'PROSPECT_CONSENT_NOT_ACTIVE' using errcode='55000'; end if;
 update public.platform_prospect_consents set status='withdrawn',withdrawn_at=now(),withdrawal_reason=btrim(p_reason) where id=p_consent_id returning * into v_consent;
 update public.platform_demo_workspaces set status='paused',updated_at=now() where consent_id=p_consent_id and status in ('provisioning','ready');
 insert into public.platform_prospect_events(prospect_id,actor_user_id,event_type,metadata)
 values(v_consent.prospect_id,p_actor_user_id,'consent_withdrawn',jsonb_build_object('consent_id',p_consent_id,'reason',btrim(p_reason)));
 return to_jsonb(v_consent);
end;
$function$;

revoke all on function public.platform_record_prospect_consent(uuid,uuid,text,text,text,text,text,text,text[],text,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function public.platform_create_demo_workspace(uuid,uuid,timestamptz,text) from public,anon,authenticated;
revoke all on function public.platform_withdraw_prospect_consent(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.platform_record_prospect_consent(uuid,uuid,text,text,text,text,text,text,text[],text,timestamptz,timestamptz) to service_role;
grant execute on function public.platform_create_demo_workspace(uuid,uuid,timestamptz,text) to service_role;
grant execute on function public.platform_withdraw_prospect_consent(uuid,uuid,text) to service_role;

create or replace function public.platform_activate_demo_workspace(p_actor_user_id uuid,p_demo_workspace_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype;v_consent public.platform_prospect_consents%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status<>'provisioning' then raise exception 'DEMO_WORKSPACE_NOT_PROVISIONING' using errcode='55000'; end if;
 if v_workspace.expires_at<=now() then raise exception 'DEMO_WORKSPACE_EXPIRED' using errcode='55000'; end if;
 if not exists(select 1 from storage.buckets where id='prospect-demo-documents' and public=false) then raise exception 'DEMO_PRIVATE_STORAGE_NOT_READY' using errcode='55000'; end if;
 select * into v_consent from public.platform_prospect_consents where id=v_workspace.consent_id and status='active' and (expires_at is null or expires_at>now()) for update;
 if not found then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 if not (array['receive','store','process','display','retain']::text[] <@ v_consent.permitted_scopes) then raise exception 'PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING' using errcode='55000'; end if;
 update public.platform_demo_workspaces set status='ready',updated_at=now() where id=p_demo_workspace_id returning * into v_workspace;
 insert into public.platform_demo_workspace_events(demo_workspace_id,prospect_id,actor_user_id,event_type,metadata)
 values(v_workspace.id,v_workspace.prospect_id,p_actor_user_id,'workspace_activated',jsonb_build_object('consent_id',v_workspace.consent_id));
 return to_jsonb(v_workspace);
end;
$function$;
revoke all on function public.platform_activate_demo_workspace(uuid,uuid) from public,anon,authenticated;
grant execute on function public.platform_activate_demo_workspace(uuid,uuid) to service_role;

-- Phase 83: private, service-role-only prospect document storage.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('prospect-demo-documents','prospect-demo-documents',false,52428800,
 array['application/pdf','image/jpeg','image/png','image/tiff','image/webp','text/csv','application/xml'])
on conflict(id) do update set public=false,file_size_limit=52428800,
 allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.platform_demo_documents (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
 original_filename text not null check (length(original_filename) between 1 and 240 and position('/' in original_filename)=0 and position(chr(92) in original_filename)=0),
 file_extension text not null check (file_extension in ('pdf','jpg','jpeg','png','tif','tiff','webp','csv','xml')),
 detected_media_type text not null check (detected_media_type in ('application/pdf','image/jpeg','image/png','image/tiff','image/webp','text/csv','application/xml')),
 byte_size bigint not null check (byte_size between 1 and 52428800),
 sha256_hex text not null check (sha256_hex ~ '^[a-f0-9]{64}$'),
 storage_key text not null unique,
 upload_status text not null default 'scanning' check (upload_status in ('scanning','clean','quarantined','upload_failed')),
 scan_status text not null default 'pending' check (scan_status in ('pending','clean','infected','error')),
 scanner_name text,
 scanner_version text,
 threat_name text,
 scan_error_code text,
 scanned_at timestamptz,
 uploaded_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(demo_workspace_id,idempotency_key),
 unique(demo_workspace_id,sha256_hex),
 constraint demo_document_key_scope check (storage_key like 'demos/'||demo_workspace_id::text||'/quarantine/'||id::text||'/%')
);
create index if not exists platform_demo_documents_workspace_idx on public.platform_demo_documents(demo_workspace_id,created_at desc,id desc);
create index if not exists platform_demo_documents_scan_idx on public.platform_demo_documents(upload_status,created_at) where upload_status in ('scanning','quarantined');

create table if not exists public.platform_demo_document_events (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 demo_document_id uuid not null references public.platform_demo_documents(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 event_type text not null check (event_type in ('upload_reserved','scan_clean','scan_blocked','upload_failed')),
 metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now()
);
create index if not exists platform_demo_document_events_idx on public.platform_demo_document_events(demo_document_id,created_at desc);

alter table public.platform_demo_documents enable row level security;
alter table public.platform_demo_document_events enable row level security;
revoke all on public.platform_demo_documents,public.platform_demo_document_events from anon,authenticated;
grant select,insert,update on public.platform_demo_documents to service_role;
grant select,insert on public.platform_demo_document_events to service_role;

create or replace function public.platform_reserve_demo_document(
 p_actor_user_id uuid,p_demo_workspace_id uuid,p_idempotency_key text,p_original_filename text,
 p_file_extension text,p_detected_media_type text,p_byte_size bigint,p_sha256_hex text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_workspace public.platform_demo_workspaces%rowtype; v_consent public.platform_prospect_consents%rowtype; v_document public.platform_demo_documents%rowtype; v_id uuid:=gen_random_uuid(); v_key text;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_workspace from public.platform_demo_workspaces where id=p_demo_workspace_id for update;
 if not found then raise exception 'DEMO_WORKSPACE_NOT_FOUND' using errcode='P0002'; end if;
 if v_workspace.status not in ('provisioning','ready') or v_workspace.expires_at<=now() or v_workspace.legal_hold then raise exception 'DEMO_WORKSPACE_NOT_ACTIVE' using errcode='55000'; end if;
 select * into v_consent from public.platform_prospect_consents where id=v_workspace.consent_id and prospect_id=v_workspace.prospect_id and status='active' and (expires_at is null or expires_at>now()) for update;
 if not found then raise exception 'ACTIVE_PROSPECT_CONSENT_REQUIRED' using errcode='55000'; end if;
 if not (array['receive','store','process','display','retain']::text[] <@ v_consent.permitted_scopes) then raise exception 'PROSPECT_CONSENT_REQUIRED_SCOPES_MISSING' using errcode='55000'; end if;
 if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then raise exception 'INVALID_DEMO_UPLOAD_IDEMPOTENCY_KEY' using errcode='22023'; end if;
 if p_original_filename is null or length(p_original_filename) not between 1 and 240 or position('/' in p_original_filename)>0 or position(chr(92) in p_original_filename)>0 then raise exception 'INVALID_DEMO_UPLOAD_FILENAME' using errcode='22023'; end if;
 if p_file_extension not in ('pdf','jpg','jpeg','png','tif','tiff','webp','csv','xml') then raise exception 'INVALID_DEMO_UPLOAD_EXTENSION' using errcode='22023'; end if;
 if p_detected_media_type not in ('application/pdf','image/jpeg','image/png','image/tiff','image/webp','text/csv','application/xml') then raise exception 'INVALID_DEMO_UPLOAD_MEDIA_TYPE' using errcode='22023'; end if;
 if p_byte_size is null or p_byte_size not between 1 and 52428800 or p_sha256_hex is null or p_sha256_hex !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_DEMO_UPLOAD_METADATA' using errcode='22023'; end if;
 select * into v_document from public.platform_demo_documents where demo_workspace_id=p_demo_workspace_id and idempotency_key=p_idempotency_key;
 if found then
   if v_document.sha256_hex<>p_sha256_hex then raise exception 'DEMO_UPLOAD_IDEMPOTENCY_CONFLICT' using errcode='23505'; end if;
   return jsonb_build_object('replayed',true,'document',to_jsonb(v_document));
 end if;
 if exists(select 1 from public.platform_demo_documents where demo_workspace_id=p_demo_workspace_id and sha256_hex=p_sha256_hex) then raise exception 'DEMO_DOCUMENT_DUPLICATE' using errcode='23505'; end if;
 v_key:='demos/'||p_demo_workspace_id::text||'/quarantine/'||v_id::text||'/'||p_sha256_hex||'.'||p_file_extension;
 insert into public.platform_demo_documents(id,demo_workspace_id,prospect_id,idempotency_key,original_filename,file_extension,detected_media_type,byte_size,sha256_hex,storage_key,uploaded_by)
 values(v_id,p_demo_workspace_id,v_workspace.prospect_id,p_idempotency_key,p_original_filename,p_file_extension,p_detected_media_type,p_byte_size,p_sha256_hex,v_key,p_actor_user_id)
 returning * into v_document;
 insert into public.platform_demo_document_events(demo_workspace_id,prospect_id,demo_document_id,actor_user_id,event_type,metadata)
 values(p_demo_workspace_id,v_workspace.prospect_id,v_document.id,p_actor_user_id,'upload_reserved',jsonb_build_object('byte_size',p_byte_size,'sha256',p_sha256_hex,'media_type',p_detected_media_type));
 return jsonb_build_object('replayed',false,'document',to_jsonb(v_document));
end;
$function$;

create or replace function public.platform_finalize_demo_document_scan(
 p_actor_user_id uuid,p_demo_document_id uuid,p_scan_status text,p_scanner_name text,
 p_scanner_version text,p_threat_name text,p_error_code text
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_document public.platform_demo_documents%rowtype; v_event text;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 select * into v_document from public.platform_demo_documents where id=p_demo_document_id for update;
 if not found then raise exception 'DEMO_DOCUMENT_NOT_FOUND' using errcode='P0002'; end if;
 if v_document.upload_status<>'scanning' or v_document.scan_status<>'pending' then raise exception 'DEMO_DOCUMENT_SCAN_ALREADY_FINALIZED' using errcode='55000'; end if;
 if p_scan_status not in ('clean','infected','error') then raise exception 'INVALID_DEMO_SCAN_STATUS' using errcode='22023'; end if;
 update public.platform_demo_documents set scan_status=p_scan_status,upload_status=case when p_scan_status='clean' then 'clean' else 'quarantined' end,
  scanner_name=left(coalesce(p_scanner_name,'configured_scanner'),100),scanner_version=left(p_scanner_version,100),threat_name=case when p_scan_status='infected' then left(p_threat_name,200) else null end,
  scan_error_code=case when p_scan_status='error' then left(regexp_replace(coalesce(p_error_code,'SCANNER_ERROR'),'[^A-Z0-9_]','','g'),80) else null end,scanned_at=now(),updated_at=now()
 where id=p_demo_document_id returning * into v_document;
 v_event:=case when p_scan_status='clean' then 'scan_clean' else 'scan_blocked' end;
 insert into public.platform_demo_document_events(demo_workspace_id,prospect_id,demo_document_id,actor_user_id,event_type,metadata)
 values(v_document.demo_workspace_id,v_document.prospect_id,v_document.id,p_actor_user_id,v_event,jsonb_build_object('scan_status',p_scan_status,'scanner_name',v_document.scanner_name,'error_code',v_document.scan_error_code));
 return to_jsonb(v_document);
end;
$function$;

create or replace function public.platform_fail_demo_document_upload(p_actor_user_id uuid,p_demo_document_id uuid,p_error_code text)
returns boolean language plpgsql security definer set search_path='' as $function$
declare v_document public.platform_demo_documents%rowtype;
begin
 if p_actor_user_id is null or not exists(select 1 from auth.users where id=p_actor_user_id) then raise exception 'PLATFORM_ACTOR_INVALID' using errcode='42501'; end if;
 update public.platform_demo_documents set upload_status='upload_failed',scan_status='error',scan_error_code=left(regexp_replace(coalesce(p_error_code,'STORAGE_UPLOAD_FAILED'),'[^A-Z0-9_]','','g'),80),updated_at=now()
 where id=p_demo_document_id and upload_status='scanning' returning * into v_document;
 if not found then return false; end if;
 insert into public.platform_demo_document_events(demo_workspace_id,prospect_id,demo_document_id,actor_user_id,event_type,metadata)
 values(v_document.demo_workspace_id,v_document.prospect_id,v_document.id,p_actor_user_id,'upload_failed',jsonb_build_object('error_code',v_document.scan_error_code));
 return true;
end;
$function$;

revoke all on function public.platform_reserve_demo_document(uuid,uuid,text,text,text,text,bigint,text) from public,anon,authenticated;
revoke all on function public.platform_finalize_demo_document_scan(uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
revoke all on function public.platform_fail_demo_document_upload(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.platform_reserve_demo_document(uuid,uuid,text,text,text,text,bigint,text) to service_role;
grant execute on function public.platform_finalize_demo_document_scan(uuid,uuid,text,text,text,text,text) to service_role;
grant execute on function public.platform_fail_demo_document_upload(uuid,uuid,text) to service_role;

-- Phase 85: workspace-level access audit for document listing and preview access.
create table if not exists public.platform_demo_workspace_events (
 id uuid primary key default gen_random_uuid(),
 demo_workspace_id uuid not null references public.platform_demo_workspaces(id) on delete restrict,
 prospect_id uuid not null references public.platform_prospects(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 event_type text not null check (event_type in ('documents_listed','preview_url_issued','processing_job_requested','review_opened','report_generated','workspace_activated','workspace_paused','workspace_closed','retention_action','processing_job_completed','processing_job_failed','field_decision_recorded')),
 object_id uuid,
 metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now()
);
create index if not exists platform_demo_workspace_events_idx on public.platform_demo_workspace_events(demo_workspace_id,created_at desc);
alter table public.platform_demo_workspace_events enable row level security;
revoke all on public.platform_demo_workspace_events from anon,authenticated;
grant select,insert on public.platform_demo_workspace_events to service_role;
