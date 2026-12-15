import { sendGmailNotification, sendMicrosoftGraphNotification, sendMetaWhatsAppTemplate } from '../providers/notification-delivery.mjs';

function codeOf(error) { const code = error?.code ?? error?.message ?? 'NOTIFICATION_DELIVERY_FAILED'; return /^[A-Z0-9_]{3,80}$/.test(code) ? code : 'NOTIFICATION_DELIVERY_FAILED'; }
function boundedReason(value) { return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 900); }

async function loadActiveIntegration(adminClient, event) {
  const { data, error } = await adminClient.from('integrations').select('id,tenant_id,provider,channel,status,secret_ref')
    .eq('tenant_id', event.tenant_id).eq('id', event.integration_id).eq('provider', event.provider).eq('channel', event.channel).eq('status', 'active').maybeSingle();
  if (error || !data?.id || !data.secret_ref) throw new Error('NOTIFICATION_INTEGRATION_NOT_ACTIVE');
  return data;
}

async function recordDeliveryAttempt(adminClient,event,outcome,providerMessageId=null,errorCode=null){
  try { await adminClient.from('notification_delivery_attempts').insert({tenant_id:event.tenant_id,outbox_event_id:event.event_id,attempt_number:Number(event.publish_attempts??1),provider:event.provider,channel:event.channel,outcome,provider_message_id:providerMessageId,error_code:errorCode}); } catch { /* delivery outcome must not be retried merely because telemetry storage is temporarily unavailable */ }
}

async function deliverOne({ adminClient, event, workerId, resolveIntegrationCredentials, fetchImpl, env }) {
  try {
    if (event.event_type !== 'shipment.missing_information_requested' || event.channel !== 'email' && event.channel !== 'whatsapp') throw new Error('NOTIFICATION_EVENT_UNSUPPORTED');
    const integration = await loadActiveIntegration(adminClient, event);
    const credentials = await resolveIntegrationCredentials(integration.secret_ref, integration.provider, event.tenant_id);
    const shipmentId = event.payload?.shipment_id;
    if (typeof shipmentId !== 'string') throw new Error('NOTIFICATION_SHIPMENT_REFERENCE_MISSING');
    const { data: shipment, error: shipmentError } = await adminClient.from('shipments').select('display_reference')
      .eq('tenant_id', event.tenant_id).eq('id', shipmentId).maybeSingle();
    if (shipmentError || !shipment?.display_reference) throw new Error('NOTIFICATION_SHIPMENT_NOT_FOUND');
    const reference = String(shipment.display_reference).slice(0, 120);
    const reason = boundedReason(event.payload?.reason);
    if (!reason) throw new Error('NOTIFICATION_REASON_MISSING');
    const message = `Additional information is required for shipment ${reference}.\n\nRequested information: ${reason}\n\nReference: ${event.correlation_id}\n\nPlease reply to your logistics/clearing team.`;
    let delivery;
    if (event.channel === 'email' && event.provider === 'gmail') {
      delivery = await sendGmailNotification({ accessToken: credentials.accessToken, scope: credentials.scope, recipient: event.recipient, subject: `Information required — shipment ${reference}`, text: message, fetchImpl });
    } else if (event.channel === 'email' && event.provider === 'microsoft_graph') {
      delivery = await sendMicrosoftGraphNotification({ accessToken: credentials.accessToken, scope: credentials.scope, recipient: event.recipient, subject: `Information required — shipment ${reference}`, text: message, fetchImpl });
    } else if (event.channel === 'whatsapp' && event.provider === 'meta_whatsapp') {
      delivery = await sendMetaWhatsAppTemplate({ accessToken: credentials.accessToken, phoneNumberId: credentials.phoneNumberId, graphVersion: credentials.graphVersion ?? env.META_GRAPH_VERSION ?? 'v27.0', recipient: event.recipient, templateName: event.template_name, templateLanguage: event.template_language, parameters: [reference, reason], fetchImpl });
    } else throw new Error('NOTIFICATION_PROVIDER_CHANNEL_MISMATCH');
    const { data: completed, error: completeError } = await adminClient.rpc('complete_notification_outbox', {
      p_event_id: event.event_id, p_lease_token: event.lease_token, p_provider_message_id: delivery.providerMessageId ?? null,
    });
    if (completeError || completed !== true) throw new Error('NOTIFICATION_OUTBOX_COMPLETION_FAILED');
    await recordDeliveryAttempt(adminClient,event,'accepted',delivery.providerMessageId??null,null);
    return { ok: true, eventId: event.event_id, provider: event.provider, channel: event.channel };
  } catch (error) {
    const errorCode = codeOf(error);
    const retrySeconds = Math.min(3600, 30 * (2 ** Math.max(0, Math.min(Number(event.publish_attempts ?? 1) - 1, 7))));
    await adminClient.rpc('fail_notification_outbox', {
      p_event_id: event.event_id, p_lease_token: event.lease_token, p_error_code: errorCode, p_retry_seconds: retrySeconds,
    }).catch(() => {});
    await recordDeliveryAttempt(adminClient,event,'failed',null,errorCode);
    return { ok: false, eventId: event.event_id, errorCode };
  }
}

export async function runNotificationOutboxBatch({ adminClient, workerId, resolveIntegrationCredentials, fetchImpl = fetch, env = process.env, limit = 5 }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('NOTIFICATION_OUTBOX_LIMIT_INVALID');
  const { data: events, error } = await adminClient.rpc('claim_notification_outbox', { p_worker_id: workerId, p_limit: limit, p_lease_seconds: 90 });
  if (error) throw new Error('NOTIFICATION_OUTBOX_CLAIM_FAILED');
  const results = await Promise.all((events ?? []).map(event => deliverOne({ adminClient, event, workerId, resolveIntegrationCredentials, fetchImpl, env })));
  return { claimed: (events ?? []).length, delivered: results.filter(x => x.ok).length, failed: results.filter(x => !x.ok).length, results };
}
