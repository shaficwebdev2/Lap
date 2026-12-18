import { randomUUID } from 'node:crypto';
import { createSupabaseAdmin } from './infra/supabase-admin.mjs';
import { createIntegrationCredentialResolver } from './infra/integration-credentials.mjs';
import { runIntakeWorkerBatch } from './services/intake-worker.mjs';
import { runDocumentProcessingBatch } from './services/document-processing-worker.mjs';
import { runDemoProcessingBatch } from './services/demo-processing-worker.mjs';
import { createGoogleDocumentAiProvider } from './document-processing/google-document-ai.mjs';
import { runEmailSubscriptionMaintenance } from './services/email-subscription-maintenance.mjs';
import { runNotificationOutboxBatch } from './services/notification-outbox-worker.mjs';
import { runMemberAccountActionRecoveryBatch } from './services/member-account-recovery.mjs';
import { dispatchDueMissingInformationReminders } from './services/reminder-scheduler.mjs';
import { createClamAvScanner } from './providers/clamav-scanner.mjs';
import { persistWorkerHeartbeat, workerOperationalStatus } from './services/worker-heartbeat.mjs';

const adminClient = createSupabaseAdmin();
const workerId = `${process.env.WORKER_ID ?? 'logistics-worker'}-${randomUUID()}`;
const resolveIntegrationCredentials = createIntegrationCredentialResolver({ adminClient });
const ocrProvider = createGoogleDocumentAiProvider();
const fileScanner = createClamAvScanner();
let stopping = false;
let lastEmailSubscriptionMaintenanceAt = 0;
let emailSubscriptionOffset = 0;
let lastMemberAccountRecoveryAt = 0;
let lastReminderDispatchAt = 0;
let heartbeatTimer = null;
let heartbeatFailureLogged = false;

async function writeWorkerHeartbeat(status = 'healthy') {
  const scannerConfigured = Boolean(fileScanner);
  const ocrConfigured = Boolean(ocrProvider);
  await persistWorkerHeartbeat(adminClient, { workerId, status: workerOperationalStatus({ status, scannerConfigured, ocrConfigured, requireSecurityScan: process.env.REQUIRE_DOCUMENT_SECURITY_SCAN !== 'false' }), capabilities: { intake: true, document_processing: true, notification_delivery: true, account_recovery: true, scanner_configured: scannerConfigured, ocr_configured: ocrConfigured, demo_processing_enabled: process.env.ENABLE_DEMO_PROCESSING === 'true' } });
  heartbeatFailureLogged = false;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  try { await writeWorkerHeartbeat('starting'); } catch { process.stderr.write(`${JSON.stringify({ event: 'worker_heartbeat_unavailable', code: 'WORKER_HEARTBEAT_WRITE_FAILED' })}\n`); }
  heartbeatTimer = setInterval(() => { writeWorkerHeartbeat('healthy').catch(() => { if (!heartbeatFailureLogged) { heartbeatFailureLogged = true; process.stderr.write(`${JSON.stringify({ event: 'worker_heartbeat_unavailable', code: 'WORKER_HEARTBEAT_WRITE_FAILED' })}\n`); } }); }, 30000);
  heartbeatTimer.unref?.();
  while (!stopping) {
    try {
      let emailSubscriptions = null;
      let accountRecovery = null;
      let reminders = null;
      if (Date.now() - lastMemberAccountRecoveryAt >= 60 * 1000) {
        lastMemberAccountRecoveryAt = Date.now();
        try { accountRecovery = await runMemberAccountActionRecoveryBatch({ adminClient, workerId, limit: 20 }); }
        catch (error) { process.stderr.write(`${JSON.stringify({ event: 'member_account_recovery_error', code: error.code ?? 'MEMBER_ACCOUNT_RECOVERY_FAILED' })}\n`); }
      }
      if (Date.now() - lastEmailSubscriptionMaintenanceAt >= 15 * 60 * 1000) {
        lastEmailSubscriptionMaintenanceAt = Date.now();
        try { emailSubscriptions = await runEmailSubscriptionMaintenance({ adminClient, workerId, resolveIntegrationCredentials, limit: 100, offset: emailSubscriptionOffset });
          emailSubscriptionOffset = emailSubscriptions.nextOffset; }
        catch (error) { process.stderr.write(`${JSON.stringify({ event: 'email_subscription_maintenance_error', code: error.code ?? 'EMAIL_SUBSCRIPTION_MAINTENANCE_FAILED' })}\n`); }
      }
      if (Date.now() - lastReminderDispatchAt >= 60 * 1000) {
        lastReminderDispatchAt = Date.now();
        try { reminders = await dispatchDueMissingInformationReminders(adminClient,{limit:50}); }
        catch (error) { process.stderr.write(`${JSON.stringify({ event: 'reminder_dispatch_error', code: error.code ?? 'REMINDER_DISPATCH_FAILED' })}\n`); }
      }
      const [intake, processing, demoProcessing, notifications] = await Promise.all([
        runIntakeWorkerBatch({ adminClient, workerId, resolveIntegrationCredentials, limit: 4, leaseSeconds: 90, trackIntakeReceipts: process.env.ENABLE_DURABLE_INTAKE_RECEIPTS !== 'false', fileScanner, requireSecurityScan: process.env.REQUIRE_DOCUMENT_SECURITY_SCAN !== 'false' }),
        runDocumentProcessingBatch({ adminClient, workerId, limit: 2, leaseSeconds: 120, ocrProvider, requireSecurityScan: process.env.REQUIRE_DOCUMENT_SECURITY_SCAN !== 'false', persistProvenance: process.env.ENABLE_FIELD_PROVENANCE !== 'false' }),
        runDemoProcessingBatch({ adminClient, workerId, limit: 1, leaseSeconds: 120, ocrProvider, scanner: fileScanner, enabled: process.env.ENABLE_DEMO_PROCESSING === 'true' }),
        runNotificationOutboxBatch({ adminClient, workerId, resolveIntegrationCredentials, limit: 5 }),
      ]);
      const claimed = intake.claimed + processing.claimed + demoProcessing.claimed + notifications.claimed;
      const failed = [...intake.results, ...processing.results].filter((result) => !result.ok).length + demoProcessing.failed + notifications.failed;
      if (claimed > 0) process.stdout.write(`${JSON.stringify({ event: 'worker_batch', claimed, failed, intake: intake.claimed, documentProcessing: processing.claimed, demoProcessing: demoProcessing.claimed })}\n`);
      if (emailSubscriptions && (emailSubscriptions.renewed > 0 || emailSubscriptions.failed > 0)) process.stdout.write(`${JSON.stringify({ event: 'email_subscription_maintenance', scanned: emailSubscriptions.scanned, renewed: emailSubscriptions.renewed, failed: emailSubscriptions.failed })}\n`);
      if (reminders?.enqueued > 0) process.stdout.write(`${JSON.stringify({ event: 'missing_information_reminders_enqueued', count: reminders.enqueued })}\n`);
      if (notifications.claimed > 0) process.stdout.write(`${JSON.stringify({ event: 'notification_outbox_batch', claimed: notifications.claimed, delivered: notifications.delivered, failed: notifications.failed })}\n`);
      if (accountRecovery && accountRecovery.claimed > 0) process.stdout.write(`${JSON.stringify({ event: 'member_account_recovery_batch', discovered: accountRecovery.discovered, claimed: accountRecovery.claimed, outcomes: accountRecovery.outcomes })}\n`);
      if (claimed === 0) await sleep(5000);
      else if (failed > 0) await sleep(1500);
    } catch (error) {
      // Do not log provider payloads, credentials, or document metadata.
      process.stderr.write(`${JSON.stringify({ event: 'worker_loop_error', code: error.code ?? 'WORKER_LOOP_FAILED' })}\n`);
      await sleep(5000);
    }
  }
}

function shutdown() { stopping = true; if (heartbeatTimer) clearInterval(heartbeatTimer); writeWorkerHeartbeat('stopped').catch(() => {}); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
main().catch(() => { process.exitCode = 1; });
