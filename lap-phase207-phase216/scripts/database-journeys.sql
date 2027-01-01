BEGIN;

DO $journey$
DECLARE
  v_actor uuid := '10000000-0000-4000-8000-000000000001';
  v_owner uuid := '10000000-0000-4000-8000-000000000002';
  v_second_owner uuid := '10000000-0000-4000-8000-000000000003';
  v_prospect jsonb;
  v_consent jsonb;
  v_workspace jsonb;
  v_document jsonb;
  v_processing jsonb;
  v_claimed jsonb;
  v_profile jsonb;
  v_conversion jsonb;
  v_tenant jsonb;
  v_tenant_id uuid;
  v_consent_id uuid;
  v_workspace_id uuid;
  v_document_id uuid;
  v_job_id uuid;
  v_run_id uuid;
  v_storage_key text;
  v_manifest jsonb;
  v_purge jsonb;
  v_password_state boolean;
  v_output text := 'DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION' || E'\n' || 'Invoice Number' || E'\n' || 'INV-TEST-001';
BEGIN
  INSERT INTO auth.users(id,email,email_confirmed_at,deleted_at)
  VALUES(v_actor,'platform-owner@example.test',now(),null),
        (v_owner,'converted-owner@example.test',now(),null),
        (v_second_owner,'new-owner@example.test',now(),null);

  -- Prospect -> permission -> demo workspace.
  v_prospect:=public.platform_create_prospect(v_actor,'Synthetic Demo Journey Ltd','Kampala, Uganda','contact@example.test',null,'Synthetic Contact','Operations Manager','database-ci',now(),null,null);
  v_consent:=public.platform_record_prospect_consent(v_actor,(v_prospect->>'id')::uuid,'Synthetic Contact','Operations Manager','written',
    'demo-consent-v1','Synthetic consent snapshot for automated database journey testing.','Process one synthetic shipment document for demo review.',
    array['receive','store','process','display','retain']::text[],'synthetic-consent-evidence',now(),now()+interval '14 days');
  v_consent_id:=(v_consent->>'id')::uuid;
  v_workspace:=public.platform_create_demo_workspace(v_actor,(v_prospect->>'id')::uuid,now()+interval '7 days','demo-ci-v1');
  v_workspace_id:=(v_workspace->>'id')::uuid;
  PERFORM public.platform_activate_demo_workspace(v_actor,v_workspace_id);

  -- Upload reservation -> clean scan -> durable processing -> human review.
  v_document:=public.platform_reserve_demo_document(v_actor,v_workspace_id,'database-ci-upload-0001','invoice.pdf','pdf','application/pdf',1234,repeat('a',64));
  v_document_id:=(v_document->'document'->>'id')::uuid;
  v_storage_key:=v_document->'document'->>'storage_key';
  INSERT INTO storage.objects(bucket_id,name) VALUES('prospect-demo-documents',v_storage_key);
  PERFORM public.platform_finalize_demo_document_scan(v_actor,v_document_id,'clean','synthetic-ci-scanner','1',null,null);
  v_processing:=public.platform_request_demo_processing(v_actor,v_workspace_id,v_document_id,'database-ci-processing-0001');
  v_job_id:=(v_processing->'job'->>'id')::uuid;
  v_run_id:=(v_processing->'run'->>'id')::uuid;
  SELECT * INTO v_claimed FROM public.platform_claim_demo_processing_jobs('database-ci-worker-01',1,120) LIMIT 1;
  IF v_claimed IS NULL OR (v_claimed->>'id')::uuid<>v_job_id THEN RAISE EXCEPTION 'CI_DEMO_JOB_CLAIM_FAILED'; END IF;
  IF NOT public.platform_start_demo_processing_job(v_job_id,'database-ci-worker-01') THEN RAISE EXCEPTION 'CI_DEMO_JOB_START_FAILED'; END IF;
  IF NOT public.platform_complete_demo_processing_job(v_job_id,'database-ci-worker-01','commercial_invoice',0.95,'english',repeat('c',64),'synthetic-ci-ocr','1',
    jsonb_build_object('fields',jsonb_build_array(jsonb_build_object('field_name','invoice_number','value_json','INV-TEST-001','field_state','found','ocr_confidence',0.95,'extraction_confidence',0.90,
      '_evidence',jsonb_build_array(jsonb_build_object('pageNumber',1,'sourceText','Invoice Number INV-TEST-001'))))),
    'needs_review',null) THEN RAISE EXCEPTION 'CI_DEMO_JOB_COMPLETION_FAILED'; END IF;

  PERFORM public.platform_record_demo_field_decision(v_actor,v_workspace_id,v_document_id,v_run_id,1,'invoice_number','confirmed',null,
    'Confirmed against the synthetic source document.',1,'Invoice Number INV-TEST-001');
  v_profile:=public.platform_create_demo_output_profile(v_actor,v_workspace_id,'Synthetic verified CSV',
    '[{"field_name":"invoice_number","header":"Invoice Number"}]'::jsonb,'{"delimiter":","}'::jsonb,null,null,null,
    'Synthetic prospect-approved CSV header sample.',true);
  PERFORM public.platform_record_demo_output_preview(v_actor,v_workspace_id,v_document_id,v_run_id,(v_profile->>'id')::uuid,'csv',repeat('a',64),repeat('b',64),v_output);

  -- Prospect conversion creates a fresh pending tenant, reuses a confirmed
  -- owner account, saves the default profile, and does not transfer demo files.
  v_conversion:=public.platform_convert_demo_prospect_by_email(v_actor,v_workspace_id,'converted-owner@example.test',
    'Synthetic Demo Journey Ltd','synthetic-demo-journey','Approved synthetic database conversion journey.');
  v_tenant_id:=(v_conversion->'tenant'->>'tenant_id')::uuid;
  IF (v_conversion->>'demo_documents_transferred')::boolean THEN RAISE EXCEPTION 'CI_DEMO_DOCUMENTS_WERE_TRANSFERRED'; END IF;
  SELECT must_change_password INTO v_password_state FROM public.tenant_memberships WHERE tenant_id=v_tenant_id AND user_id=v_owner;
  IF v_password_state IS DISTINCT FROM false THEN RAISE EXCEPTION 'CI_CONVERTED_OWNER_PASSWORD_LOCK_INVALID'; END IF;
  PERFORM public.platform_activate_tenant(v_tenant_id,v_actor,'manual','Activate synthetic conversion tenant after readiness checks.');
  IF (public.platform_get_tenant_readiness(v_tenant_id)->>'stage')<>'setting_up' THEN RAISE EXCEPTION 'CI_TENANT_ACTIVATION_STAGE_INVALID'; END IF;
  PERFORM public.platform_record_tenant_customer_acceptance(v_tenant_id,v_actor,'Synthetic Owner','Company Director','email','synthetic-acceptance-evidence');
  BEGIN
    PERFORM public.platform_mark_tenant_live(v_tenant_id,v_actor,'Attempting to bypass the missing CSV and sample gates.');
    RAISE EXCEPTION 'CI_GO_LIVE_GATE_WAS_BYPASSED';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM<>'TENANT_GO_LIVE_READINESS_INCOMPLETE' THEN RAISE; END IF;
  END;
  IF (SELECT go_live_at IS NOT NULL FROM public.tenants WHERE id=v_tenant_id) THEN RAISE EXCEPTION 'CI_TENANT_MARKED_LIVE_WITHOUT_CSV_SAMPLE'; END IF;

  -- A newly provisioned company administrator is locked until first password change.
  v_tenant:=public.platform_create_tenant_with_owner(v_actor,v_second_owner,'Synthetic Password Gate Ltd','synthetic-password-gate','Create a synthetic owner account for password-gate testing.');
  v_tenant_id:=(v_tenant->>'tenant_id')::uuid;
  SELECT must_change_password INTO v_password_state FROM public.tenant_memberships WHERE tenant_id=v_tenant_id AND user_id=v_second_owner;
  IF v_password_state IS DISTINCT FROM true THEN RAISE EXCEPTION 'CI_INITIAL_PASSWORD_CHANGE_NOT_REQUIRED'; END IF;
  PERFORM public.platform_save_tenant_operational_profile(v_tenant_id,v_actor,'Synthetic Password Gate Ltd','UG','Africa/Kampala','en','UGX','kg','cbm',
    array['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']::text[],array['master','house']::text[],
    'Save synthetic company profile for activation gate testing.');
  PERFORM public.platform_set_tenant_intake_preference(v_tenant_id,v_actor,'manual');
  PERFORM public.platform_complete_initial_password_change(v_second_owner);
  SELECT must_change_password INTO v_password_state FROM public.tenant_memberships WHERE tenant_id=v_tenant_id AND user_id=v_second_owner;
  IF v_password_state IS DISTINCT FROM false THEN RAISE EXCEPTION 'CI_INITIAL_PASSWORD_CHANGE_NOT_COMPLETED'; END IF;
  PERFORM public.platform_activate_tenant(v_tenant_id,v_actor,'manual','Activate synthetic password-gate tenant after first password change.');

  -- Consent withdrawal stops work; dry-run purge then removes storage and
  -- explicitly deletes child rows while preserving conversion/consent history.
  PERFORM public.platform_withdraw_prospect_consent(v_actor,v_consent_id,'Synthetic consent withdrawal after completed database journey.');
  PERFORM public.platform_set_demo_legal_hold(v_actor,v_workspace_id,true,'Synthetic legal hold blocker test.');
  v_manifest:=public.platform_get_demo_purge_manifest(v_workspace_id);
  IF coalesce((v_manifest->>'can_purge')::boolean,true) THEN RAISE EXCEPTION 'CI_LEGAL_HOLD_DID_NOT_BLOCK_PURGE'; END IF;
  BEGIN
    PERFORM public.platform_begin_demo_purge(v_workspace_id,'Synthetic Demo Journey Ltd');
    RAISE EXCEPTION 'CI_PURGE_BYPASSED_LEGAL_HOLD';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM<>'DEMO_PURGE_BLOCKED' THEN RAISE; END IF;
  END;
  PERFORM public.platform_set_demo_legal_hold(v_actor,v_workspace_id,false,'Synthetic legal hold blocker test complete.');
  v_manifest:=public.platform_begin_demo_purge(v_workspace_id,'Synthetic Demo Journey Ltd');
  BEGIN
    PERFORM public.platform_set_demo_legal_hold(v_actor,v_workspace_id,true,'Attempt to add a hold during purge lease.');
    RAISE EXCEPTION 'CI_LEGAL_HOLD_CHANGED_DURING_PURGE';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM<>'DEMO_PURGE_IN_PROGRESS' THEN RAISE; END IF;
  END;
  DELETE FROM storage.objects WHERE bucket_id='prospect-demo-documents' AND name=v_storage_key;
  v_purge:=public.platform_finalize_demo_purge(v_actor,v_workspace_id,'Synthetic Demo Journey Ltd','Synthetic retention-safe purge integration test.',v_manifest->>'manifest_digest',v_manifest->>'purge_lease_token');
  IF NOT coalesce((v_purge->>'purged')::boolean,false) THEN RAISE EXCEPTION 'CI_DEMO_PURGE_NOT_COMPLETED'; END IF;
  IF EXISTS(SELECT 1 FROM public.platform_demo_documents WHERE demo_workspace_id=v_workspace_id)
    OR EXISTS(SELECT 1 FROM public.platform_demo_processing_runs WHERE demo_workspace_id=v_workspace_id)
    OR EXISTS(SELECT 1 FROM public.platform_demo_output_previews WHERE demo_workspace_id=v_workspace_id)
    OR EXISTS(SELECT 1 FROM public.platform_demo_output_profiles WHERE demo_workspace_id=v_workspace_id) THEN
    RAISE EXCEPTION 'CI_DEMO_PURGE_LEFT_CUSTOMER_PAYLOADS';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.platform_demo_purge_audit WHERE demo_workspace_id=v_workspace_id)
    OR NOT EXISTS(SELECT 1 FROM public.platform_demo_conversions WHERE demo_workspace_id=v_workspace_id)
    OR NOT EXISTS(SELECT 1 FROM public.platform_prospect_consents WHERE id=v_consent_id AND status='withdrawn')
    OR NOT EXISTS(SELECT 1 FROM public.platform_demo_workspaces WHERE id=v_workspace_id AND purged_at IS NOT NULL) THEN
    RAISE EXCEPTION 'CI_DEMO_PURGE_MINIMAL_AUDIT_OR_HISTORY_MISSING';
  END IF;
END;
$journey$;

ROLLBACK;
