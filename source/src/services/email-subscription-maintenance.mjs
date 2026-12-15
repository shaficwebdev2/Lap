import { saveIntegrationCredentials } from '../infra/integration-credentials.mjs';
import { createOrRenewGmailWatch, createGraphMessageSubscription, renewGraphMessageSubscription } from '../providers/email-subscriptions.mjs';

const DAY = 24 * 60 * 60 * 1000;
function codeOf(error) { const code = error?.code ?? error?.message ?? 'EMAIL_SUBSCRIPTION_MAINTENANCE_FAILED'; return /^[A-Z0-9_]{3,80}$/.test(code) ? code : 'EMAIL_SUBSCRIPTION_MAINTENANCE_FAILED'; }

export async function runEmailSubscriptionMaintenance({ adminClient, workerId, resolveIntegrationCredentials, env = process.env, fetchImpl = fetch, now = Date.now(), limit = 100, offset = 0 }) {
  if (!adminClient || typeof workerId !== 'string' || !workerId || typeof resolveIntegrationCredentials !== 'function') throw new Error('EMAIL_SUBSCRIPTION_MAINTENANCE_ARGUMENTS_INVALID');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 1_000_000) throw new Error('EMAIL_SUBSCRIPTION_MAINTENANCE_LIMIT_INVALID');
  const { data: integrations, error } = await adminClient.from('integrations')
    .select('id,tenant_id,provider,status,secret_ref,graph_subscription_id,graph_subscription_expires_at')
    .eq('channel', 'email').eq('status', 'active').in('provider', ['gmail', 'microsoft_graph']).order('created_at',{ascending:true}).range(offset,offset+limit-1);
  if (error) throw new Error('EMAIL_SUBSCRIPTION_INTEGRATION_LIST_FAILED');
  const results = [];
  for (const integration of integrations ?? []) {
    let credentials;
    try {
      credentials = await resolveIntegrationCredentials(integration.secret_ref, integration.provider, integration.tenant_id);
      const gmailExpiry = Date.parse(credentials.gmailWatchExpiresAt ?? '');
      const graphExpiry = Date.parse(integration.graph_subscription_expires_at ?? '');
      const due = integration.provider === 'gmail'
        ? !Number.isFinite(gmailExpiry) || gmailExpiry <= now + DAY
        : !integration.graph_subscription_id || !Number.isFinite(graphExpiry) || graphExpiry <= now + 12 * 60 * 60 * 1000;
      if (!due) { results.push({ integrationId: integration.id, status: 'not_due' }); continue; }
    } catch (error) {
      results.push({ integrationId: integration.id, status: 'failed', errorCode: codeOf(error) });
      continue;
    }

    const { data: claimed, error: claimError } = await adminClient.rpc('claim_integration_credential_refresh', {
      p_tenant_id: integration.tenant_id, p_integration_id: integration.id, p_worker_id: workerId, p_lease_seconds: 120,
    });
    if (claimError) { results.push({ integrationId: integration.id, status: 'failed', errorCode: 'EMAIL_SUBSCRIPTION_LEASE_CLAIM_FAILED' }); continue; }
    if (!claimed) { results.push({ integrationId: integration.id, status: 'busy' }); continue; }

    try {
      // Re-read credentials after acquiring the shared per-integration lease.
      credentials = await resolveIntegrationCredentials(integration.secret_ref, integration.provider, integration.tenant_id);
      if (integration.provider === 'gmail') {
        if (!env.GMAIL_PUBSUB_TOPIC) throw new Error('GMAIL_PUBSUB_TOPIC_MISSING');
        const watch = await createOrRenewGmailWatch({ accessToken: credentials.accessToken, topicName: env.GMAIL_PUBSUB_TOPIC, fetchImpl });
        // Preserve an existing history cursor: moving it to the watch response can skip messages not yet synced.
        // A manually provisioned mailbox has no cursor yet, so initialize it from the first watch response.
        const nextCredentials = { ...credentials, gmailWatchExpiresAt: watch.watchExpiresAt };
        if (!/^\d+$/.test(String(nextCredentials.historyId ?? ''))) nextCredentials.historyId = watch.historyId;
        await saveIntegrationCredentials(adminClient, { tenantId: integration.tenant_id, integrationId: integration.id, credentials: nextCredentials, env });
        results.push({ integrationId: integration.id, status: 'renewed', provider: 'gmail' });
      } else {
        if (!env.MICROSOFT_GRAPH_NOTIFICATION_URL) throw new Error('GRAPH_NOTIFICATION_URL_MISSING');
        let subscription;
        if (integration.graph_subscription_id) {
          try {
            subscription = await renewGraphMessageSubscription({ accessToken: credentials.accessToken, subscriptionId: integration.graph_subscription_id, notificationUrl: env.MICROSOFT_GRAPH_NOTIFICATION_URL, now, fetchImpl });
          } catch (error) {
            if (codeOf(error) !== 'GRAPH_SUBSCRIPTION_NOT_FOUND') throw error;
          }
        }
        if (!subscription) subscription = await createGraphMessageSubscription({ accessToken: credentials.accessToken, notificationUrl: env.MICROSOFT_GRAPH_NOTIFICATION_URL, now, fetchImpl });
        const { error: updateError } = await adminClient.from('integrations').update({ graph_subscription_id: subscription.subscriptionId, graph_subscription_expires_at: subscription.expiresAt }).eq('tenant_id', integration.tenant_id).eq('id', integration.id);
        if (updateError) throw new Error('GRAPH_SUBSCRIPTION_PERSIST_FAILED');
        await saveIntegrationCredentials(adminClient, { tenantId: integration.tenant_id, integrationId: integration.id, credentials: { ...credentials, ...(subscription.clientState ? { clientState: subscription.clientState } : {}) }, env });
        results.push({ integrationId: integration.id, status: 'renewed', provider: 'microsoft_graph' });
      }
    } catch (error) {
      results.push({ integrationId: integration.id, status: 'failed', errorCode: codeOf(error) });
    } finally {
      await adminClient.rpc('release_integration_credential_refresh', { p_tenant_id: integration.tenant_id, p_integration_id: integration.id, p_worker_id: workerId }).catch(() => {});
    }
  }
  const scanned=(integrations ?? []).length;
  return { scanned, renewed: results.filter(x => x.status === 'renewed').length, failed: results.filter(x => x.status === 'failed').length, nextOffset: scanned===limit?offset+limit:0, results };
}
