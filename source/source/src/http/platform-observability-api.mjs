import { authenticateReviewRequest } from '../services/review-workspace.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const response = (statusCode, body) => ({ statusCode, body });
const drain = request => request.resume?.();
const bearer = request => /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? null;
import { resolvePlatformAdmin } from '../services/platform-admin-access.mjs';

export async function handlePlatformObservabilityApi({ request, env = process.env, userClientFactory, adminClientFactory }) {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (!['/api/v1/platform/audit', '/api/v1/platform/metrics', '/api/v1/platform/diagnostics', '/api/v1/platform/processing'].includes(path)) { drain(request); return response(404, { error: 'NOT_FOUND' }); }
  if (request.method !== 'GET') { drain(request); return response(405, { error: 'METHOD_NOT_ALLOWED' }); }
  const token = bearer(request); if (!token) { drain(request); return response(401, { error: 'AUTHENTICATION_REQUIRED' }); }
  let user;
  try {
    const factory = userClientFactory ?? (async (value, config) => (await import('../infra/supabase-user.mjs')).createSupabaseUserClient(value, config));
    user = await authenticateReviewRequest(await factory(token, env), token);
  } catch { drain(request); return response(401, { error: 'AUTHENTICATION_FAILED' }); }
  const access = await resolvePlatformAdmin(user.id, env, adminClientFactory);
  if (path.endsWith('/processing') && (!access.allowed || !['owner','administrator'].includes(access.role))) { drain(request); return response(403, { error: 'PLATFORM_ADMIN_ACCESS_REQUIRED' }); }
  if (!access.allowed && access.role !== 'analyst') { drain(request); return response(403, { error: 'PLATFORM_ADMIN_ACCESS_REQUIRED' }); }
  try {
    const factory = adminClientFactory ?? (async config => (await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(config));
    const admin = await factory(env);
    if (path.endsWith('/processing')) {
      const jobStates=['queued','leased','succeeded','retry_wait','dead_letter','cancelled'];
      const jobCounts=await Promise.all(jobStates.map(async status=>{
        const {count,error}=await admin.from('jobs').select('id',{count:'exact',head:true}).eq('status',status);
        if(error)throw new Error('PROCESSING_JOB_METRICS_UNAVAILABLE');
        return [status,count??0];
      }));
      const now=new Date().toISOString();
      const [{count:expiredLeaseCount,error:leaseError},{data:oldestQueued,error:oldestError},{data:recentJobs,error:recentError},{data:workerHeartbeats,error:workerHeartbeatError}]=await Promise.all([
        admin.from('jobs').select('id',{count:'exact',head:true}).eq('status','leased').lt('lease_expires_at',now),
        admin.from('jobs').select('created_at').eq('status','queued').order('created_at',{ascending:true}).limit(1).maybeSingle(),
        admin.from('jobs').select('status,stage,attempts,max_attempts,last_error_code,updated_at').order('updated_at',{ascending:false}).limit(20),
        admin.from('worker_heartbeats').select('worker_id,service_name,status,started_at,last_seen_at,capabilities').order('last_seen_at',{ascending:false}).limit(20),
      ]);
      if(leaseError||oldestError||recentError)throw new Error('PROCESSING_JOB_METRICS_UNAVAILABLE');
      const receiptStates=['registered','stored','verified','quarantined','processing','completed','retryable_failure','dead_letter'];
      const receiptResults=await Promise.all(receiptStates.map(async status=>{
        const {count,error}=await admin.from('intake_receipts').select('id',{count:'exact',head:true}).eq('receipt_state',status);
        return error?null:[status,count??0];
      }));
      const receiptsAvailable=receiptResults.every(Boolean);
      return response(200,{
        generated_at:now,
        jobs:{counts:Object.fromEntries(jobCounts),expired_leases:expiredLeaseCount??0,oldest_queued_at:oldestQueued?.created_at??null,recent_activity:recentJobs??[]},
        intake_receipts:{available:receiptsAvailable,counts:receiptsAvailable?Object.fromEntries(receiptResults):null},
        worker:{heartbeat_available:!workerHeartbeatError,instances:(workerHeartbeats??[]).map(row=>({...row,heartbeat_age_seconds:Math.max(0,Math.floor((Date.now()-Date.parse(row.last_seen_at))/1000)),capabilities:row.capabilities??{}})),status:workerHeartbeatError?'heartbeat_schema_unavailable':(workerHeartbeats??[]).some(row=>row.status==='healthy'&&Date.now()-Date.parse(row.last_seen_at)<90000)?'heartbeat_recent':'no_recent_heartbeat',note:'A recent heartbeat proves the worker process can reach the database; it does not prove every provider or processing pipeline is healthy.'},
        note:'Queue counts describe persisted jobs. A recent worker heartbeat confirms process liveness only; it does not prove successful OCR, provider delivery, malware scanning, or end-to-end completion.'
      });
    }
    if (path.endsWith('/diagnostics')) {
      const present = name => Boolean(String(env[name] ?? '').trim());
      const checks = {
        supabase_url: present('SUPABASE_URL'),
        supabase_anon_key: present('SUPABASE_ANON_KEY'),
        supabase_service_role_key: present('SUPABASE_SERVICE_ROLE_KEY'),
        platform_admin_allowlist: present('PLATFORM_ADMIN_USER_IDS'),
        private_scanner_host: present('CLAMAV_HOST'),
        private_scanner_port: present('CLAMAV_PORT'),
        document_scan_required: String(env.REQUIRE_DOCUMENT_SECURITY_SCAN ?? 'true').toLowerCase() !== 'false',
        demo_processing_enabled: String(env.ENABLE_DEMO_PROCESSING ?? 'false').toLowerCase() === 'true',
        durable_intake_enabled: String(env.ENABLE_DURABLE_INTAKE_RECEIPTS ?? 'false').toLowerCase() === 'true',
        gmail_oauth_client_id: present('GOOGLE_OAUTH_CLIENT_ID') || present('GMAIL_OAUTH_CLIENT_ID'),
        microsoft_oauth_client_id: present('MICROSOFT_OAUTH_CLIENT_ID'),
        meta_app_id: present('META_APP_ID'),
      };
      return response(200, { generated_at: new Date().toISOString(), checks, note: 'Only presence and boolean feature states are returned. Secret values are never exposed. Presence does not prove provider connectivity.' });
    }
    if (path.endsWith('/metrics')) {
      const tables = ['tenants', 'shipments', 'documents', 'jobs', 'platform_prospects', 'platform_demo_workspaces', 'platform_demo_documents', 'platform_admin_registry', 'platform_support_sessions'];
      const results = await Promise.all(tables.map(async table => {
        const countColumn = table === 'platform_admin_registry' ? 'user_id' : 'id';
        const { count, error } = await admin.from(table).select(countColumn, { count: 'exact', head: true });
        if (error) throw new Error(`METRIC_${table.toUpperCase()}_FAILED`);
        return [table, count ?? 0];
      }));
      return response(200, { generated_at: new Date().toISOString(), counts: Object.fromEntries(results), source: 'live_database_exact_counts', note: 'Counts are live row counts, not billing or financial revenue metrics.' });
    }
    const [audit, prospects, demos, documents, platformAdmins] = await Promise.all([
      admin.from('audit_events').select('id,tenant_id,actor_user_id,actor_kind,action,object_type,object_id,reason,created_at').order('created_at', { ascending: false }).limit(100),
      admin.from('platform_prospect_events').select('id,prospect_id,actor_user_id,event_type,previous_status,new_status,created_at').order('created_at', { ascending: false }).limit(100),
      admin.from('platform_demo_workspace_events').select('id,demo_workspace_id,prospect_id,actor_user_id,event_type,object_id,created_at').order('created_at', { ascending: false }).limit(100),
      admin.from('platform_demo_document_events').select('id,demo_workspace_id,prospect_id,demo_document_id,actor_user_id,event_type,created_at').order('created_at', { ascending: false }).limit(100),
      admin.from('platform_admin_audit').select('id,actor_user_id,action,target_type,target_id,reason,metadata,created_at').order('created_at', { ascending: false }).limit(100),
    ]);
    for (const result of [audit, prospects, demos, documents, platformAdmins]) if (result.error) throw new Error('PLATFORM_AUDIT_QUERY_FAILED');
    const events = [
      ...(audit.data ?? []).map(x => ({ id: x.id, source: 'tenant_audit', tenant_id: x.tenant_id, actor_user_id: x.actor_user_id, actor_kind: x.actor_kind, event_type: x.action, object_type: x.object_type, object_id: x.object_id, reason: x.reason, created_at: x.created_at })),
      ...(prospects.data ?? []).map(x => ({ id: x.id, source: 'prospect', prospect_id: x.prospect_id, actor_user_id: x.actor_user_id, event_type: x.event_type, previous_status: x.previous_status, new_status: x.new_status, created_at: x.created_at })),
      ...(demos.data ?? []).map(x => ({ id: x.id, source: 'demo_workspace', demo_workspace_id: x.demo_workspace_id, prospect_id: x.prospect_id, actor_user_id: x.actor_user_id, event_type: x.event_type, object_id: x.object_id, created_at: x.created_at })),
      ...(documents.data ?? []).map(x => ({ id: x.id, source: 'demo_document', demo_workspace_id: x.demo_workspace_id, prospect_id: x.prospect_id, document_id: x.demo_document_id, actor_user_id: x.actor_user_id, event_type: x.event_type, created_at: x.created_at })),
      ...(platformAdmins.data ?? []).map(x => ({ id: x.id, source: 'platform_admin', actor_user_id: x.actor_user_id, event_type: x.action, object_type: x.target_type, object_id: x.target_id, reason: x.reason, metadata: x.metadata, created_at: x.created_at })),
    ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 200);
    return response(200, { events, limit: 200, sources: ['tenant_audit', 'prospect', 'demo_workspace', 'demo_document', 'platform_admin'], note: 'This view aggregates existing audit streams; it does not imply that every infrastructure event is captured.' });
  } catch (error) {
    return response(503, { error: String(error?.message ?? 'PLATFORM_OBSERVABILITY_UNAVAILABLE').replace(/[^A-Z0-9_]/gi, '_').slice(0, 100) });
  }
}
