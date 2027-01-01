/** Lease heartbeat is compare-and-set on job id + worker owner + live lease. */
export async function heartbeatJob(client, { jobId, workerId, extendSeconds = 90 }) {
  const now = new Date().toISOString();
  const until = new Date(Date.now() + extendSeconds * 1000).toISOString();
  const { data, error } = await client.from('jobs')
    .update({ heartbeat_at: now, lease_expires_at: until, updated_at: now })
    .eq('id', jobId).eq('status', 'leased').eq('lease_owner', workerId)
    .gt('lease_expires_at', now).select('id').maybeSingle();
  if (error) throw new Error(`JOB_HEARTBEAT_FAILED:${error.code ?? 'UNKNOWN'}`);
  return Boolean(data?.id);
}

export async function completeJob(client, { jobId, workerId }) {
  const now = new Date().toISOString();
  const { data, error } = await client.from('jobs')
    .update({ status: 'succeeded', lease_owner: null, lease_expires_at: null, updated_at: now })
    .eq('id', jobId).eq('status', 'leased').eq('lease_owner', workerId)
    .gt('lease_expires_at', now).select('id').maybeSingle();
  if (error) throw new Error(`JOB_COMPLETE_FAILED:${error.code ?? 'UNKNOWN'}`);
  return Boolean(data?.id);
}

export async function failJob(client, { jobId, workerId, errorCode, retryAt, maxAttempts }) {
  if (!/^[A-Z0-9_]{3,80}$/.test(errorCode)) throw new Error('INVALID_ERROR_CODE');
  const now = new Date().toISOString();
  const { data: current, error: readError } = await client.from('jobs')
    .select('attempts,max_attempts').eq('id', jobId).eq('status', 'leased')
    .eq('lease_owner', workerId).gt('lease_expires_at', now).maybeSingle();
  if (readError) throw new Error(`JOB_READ_FAILED:${readError.code ?? 'UNKNOWN'}`);
  if (!current) return false;
  const exhausted = current.attempts >= Math.min(current.max_attempts, maxAttempts ?? current.max_attempts);
  const exponentialDelayMs = Math.min(60 * 60 * 1000, 15_000 * (2 ** Math.max(0, Math.min(current.attempts - 1, 8))));
  const patch = {
    status: exhausted ? 'dead_letter' : 'retry_wait',
    available_at: exhausted ? now : new Date(retryAt ?? Date.now() + exponentialDelayMs).toISOString(),
    lease_owner: null, lease_expires_at: null,
    last_error_code: errorCode, updated_at: now,
  };
  const { data, error } = await client.from('jobs').update(patch)
    .eq('id', jobId).eq('status', 'leased').eq('lease_owner', workerId)
    .gt('lease_expires_at', now).select('id').maybeSingle();
  if (error) throw new Error(`JOB_FAILURE_UPDATE_FAILED:${error.code ?? 'UNKNOWN'}`);
  return Boolean(data?.id);
}

/** Release a live lease for cooperative pagination without treating the yield as a failure. */
export async function yieldJob(client, { jobId, workerId, delaySeconds = 2 }) {
  if (!Number.isInteger(delaySeconds) || delaySeconds < 1 || delaySeconds > 300) throw new Error('INVALID_JOB_YIELD_DELAY');
  const { data, error } = await client.rpc('yield_processing_job', {
    p_job_id: jobId, p_worker_id: workerId, p_delay_seconds: delaySeconds,
  });
  if (error) throw new Error(`JOB_YIELD_FAILED:${error.code ?? 'UNKNOWN'}`);
  return data === 'retry_wait' || data === 'dead_letter' ? data : null;
}

/** Keeps a long-running job lease alive without overlapping heartbeat requests. */
export function startJobLeaseHeartbeat(client, { jobId, workerId, extendSeconds = 120, intervalMs = 30_000 }) {
  if (!Number.isInteger(extendSeconds) || extendSeconds < 30 || extendSeconds > 900
      || !Number.isInteger(intervalMs) || intervalMs < 5_000 || intervalMs >= extendSeconds * 1000) {
    throw new Error('INVALID_JOB_HEARTBEAT_CONFIGURATION');
  }
  let stopped = false;
  let lost = false;
  let inFlight = false;
  let heartbeatError = null;
  const tick = async () => {
    if (stopped || lost || inFlight) return;
    inFlight = true;
    try {
      const alive = await heartbeatJob(client, { jobId, workerId, extendSeconds });
      if (!alive) lost = true;
    } catch (error) {
      lost = true;
      heartbeatError = error;
    } finally {
      inFlight = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, intervalMs);
  timer.unref?.();
  return Object.freeze({
    assertOwned() {
      if (lost) throw new Error(heartbeatError ? 'JOB_HEARTBEAT_FAILED' : 'JOB_LEASE_LOST_DURING_PROCESSING');
    },
    async pulse() { await tick(); this.assertOwned(); },
    stop() { stopped = true; clearInterval(timer); },
  });
}
