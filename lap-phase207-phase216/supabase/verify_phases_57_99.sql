-- Read-only verification for the Phase 59–102 Supabase deployment.
-- Phases 57 and 58 are already applied remotely under versions 20261212190201 and 20261212190251.
-- Read-only post-deployment verification for logistics-automation-dev; Phase 102 migration groups are already applied.

with expected_tables(table_name) as (
  values
    ('shipment_identity_aliases'),
    ('field_provenance_records'),
    ('extraction_calibration_evaluations'),
    ('document_security_scans'),
    ('document_security_scan_events'),
    ('intake_receipts'),
    ('job_attempt_history'),
    ('review_decision_history'),
    ('operational_exceptions'),
    ('operational_exception_events'),
    ('notification_delivery_attempts'),
    ('notification_reminder_state'),
    ('notification_reminder_policies'),
    ('reconciliation_proposal_lifecycle_events'),
    ('platform_prospects'),
    ('platform_prospect_notes'),
    ('platform_prospect_events'),
    ('platform_prospect_consents'),
    ('platform_demo_workspaces'),
    ('platform_demo_documents'),
    ('platform_demo_document_events'),
    ('platform_demo_workspace_events'),
    ('platform_demo_processing_jobs'),
    ('platform_demo_processing_runs'),
    ('platform_demo_field_decisions'),
    ('platform_demo_output_profiles'),
    ('platform_demo_output_previews'),
    ('platform_demo_usage'),
    ('platform_demo_quota_policies'),
    ('platform_demo_conversions'),
    ('platform_demo_release_evidence')
)
select
  'table' as check_type,
  e.table_name as object_name,
  case when t.table_name is null then 'MISSING'
       when not t.rowsecurity then 'FAIL_RLS_DISABLED'
       else 'PRESENT_RLS_ENABLED' end as status,
  coalesce(t.rowsecurity::text, 'false') as rls_enabled
from expected_tables e
left join (
  select c.relname as table_name, c.relrowsecurity as rowsecurity
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
) t on t.table_name=e.table_name
order by e.table_name;

with expected_buckets(bucket_id,expected_size_bytes) as (
  values
    ('shipment-documents',52428800::bigint),
    ('shipment-outputs',52428800::bigint),
    ('shipment-schemas',5242880::bigint),
    ('format-samples',52428800::bigint),
    ('prospect-demo-documents',52428800::bigint)
)
select
  'storage_bucket' as check_type,
  e.bucket_id as object_name,
  case when b.id is null then 'MISSING'
       when b.public then 'FAIL_PUBLIC'
       when b.file_size_limit <> e.expected_size_bytes then 'FAIL_SIZE_LIMIT'
       else 'PRESENT_PRIVATE' end as status,
  coalesce(b.file_size_limit::text,'') as detail
from expected_buckets e
left join storage.buckets b on b.id=e.bucket_id
order by e.bucket_id;

-- Storage object bytes are not included in a PostgreSQL logical database dump.
-- This query is a count/size inventory; export object bytes separately if non-zero.
select
  'storage_object_inventory' as check_type,
  b.id as object_name,
  count(o.id)::text as status,
  coalesce(sum((o.metadata->>'size')::bigint),0)::text as detail
from storage.buckets b
left join storage.objects o on o.bucket_id=b.id
where b.id in ('shipment-documents','shipment-outputs','shipment-schemas','format-samples','prospect-demo-documents')
group by b.id
order by b.id;

with expected_functions(function_name) as (
  values
    ('platform_list_prospects'),
    ('platform_record_prospect_consent'),
    ('platform_create_demo_workspace'),
    ('platform_withdraw_prospect_consent'),
    ('platform_activate_demo_workspace'),
    ('platform_request_demo_processing'),
    ('platform_claim_demo_processing_jobs'),
    ('platform_record_demo_field_decision'),
    ('platform_record_demo_output_preview'),
    ('platform_convert_demo_prospect'),
    ('platform_record_demo_release_evidence'),
    ('platform_demo_release_gate_status'),
    ('platform_reclaim_expired_demo_jobs'),
    ('platform_expire_demo_workspaces'),
    ('review_create_tenant_member_v2'),
    ('claim_attachment_ingest_jobs')
)
select
  'function' as check_type,
  e.function_name as object_name,
  case when p.oid is null then 'MISSING'
       when not has_function_privilege('service_role',p.oid,'EXECUTE') then 'FAIL_SERVICE_ROLE_GRANT'
       when has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') then 'FAIL_PUBLIC_ROLE_EXECUTE'
       else 'PRESENT_SERVICE_ROLE_ONLY' end as status,
  coalesce(pg_get_function_identity_arguments(p.oid),'') as detail
from expected_functions e
left join pg_proc p on p.proname=e.function_name
left join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
where p.oid is null or n.oid is not null
order by e.function_name;

-- No authenticated/anon policies should grant access to demo objects or demo Storage.
select
  'demo_rls_policy' as check_type,
  schemaname||'.'||tablename||'.'||policyname as object_name,
  roles::text as status,
  cmd as detail
from pg_policies
where (schemaname='public' and tablename like 'platform_demo_%')
   or (
     schemaname='storage' and tablename='objects'
     and ('anon'=any(roles) or 'authenticated'=any(roles))
     and concat_ws(' ',qual,with_check) ilike '%prospect-demo-documents%'
   )
order by schemaname,tablename,policyname;


-- Phase 101 permission and supervisor-role verification.
with expected_role_permissions(role_code, permission_code, expected) as (
  values
    ('company_admin','shipments.review',true),
    ('operations_manager','shipments.review',true),
    ('document_officer','shipments.review',true),
    ('reviewer_approver','shipments.review',true),
    ('supervisor','shipments.review',true),
    ('supervisor','validation.override_blocker',true),
    ('company_admin','validation.override_blocker',false),
    ('operations_manager','validation.override_blocker',false),
    ('document_officer','validation.override_blocker',false),
    ('reviewer_approver','validation.override_blocker',false)
)
select
  'role_permission' as check_type,
  e.role_code||'.'||e.permission_code as object_name,
  case when p.code is null then 'MISSING_PERMISSION'
       when (rp.role_id is not null) = e.expected then 'PASS'
       else 'FAIL_ROLE_GRANT' end as status,
  e.expected::text as expected_granted
from expected_role_permissions e
left join public.roles r on r.scope='tenant' and r.code=e.role_code
left join public.permissions p on p.code=e.permission_code
left join public.role_permissions rp on rp.role_id=r.id and rp.permission_code=e.permission_code
order by e.role_code,e.permission_code;
