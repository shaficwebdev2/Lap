# Render deployment plan

The repository contains a Render Blueprint at `render.yaml` for the public API/review dashboard only:

- `logistics-automation-api`: Docker web service, Frankfurt region, Free plan for limited staging/low-volume use.

The durable background worker is intentionally **not** part of the default Blueprint. Render background workers require a paid plan; adding the worker to a Blueprint sync would provision a recurring-cost service. Worker source and its `npm run start:worker` command remain in the codebase, but create the worker only after the database migrations, malware scanner, provider credentials, representative document tests, recovery tests and cost review have passed and the owner has explicitly approved the recurring price.

When approved, the worker must be a separate always-running service; do not run it inside the web process or use a cron schedule for the continuous queue loop. Keep `ENABLE_DEMO_PROCESSING=false` until the prospect-demo release gates are independently passed.

## Required setup

1. Commit and push the repository, including `render.yaml`, to the Git provider connected to Render.
2. In Render, create a Blueprint from that repository and review the proposed resources before syncing.
3. Populate all `sync: false` variables in the Render Dashboard. Never put real secrets in the repository or Blueprint.
4. Set `PUBLIC_APP_URL` to the public API service URL and configure the matching provider callback/webhook URLs.
5. Set `PLATFORM_ADMIN_USER_IDS` to the comma-separated UUIDs of explicitly authorized platform operators. Keep this server-side only.
6. Generate a 32-byte random key and encode it as standard Base64 for `INTEGRATION_SECRET_ENCRYPTION_KEY`. Back it up securely; rotating it without a credential re-encryption plan will make stored provider credentials unreadable.
7. Configure Google Document AI credentials only on the worker. Configure the Supabase service-role key only in server-side services; it is never sent to the browser.
8. Deploy only the API after the correct repository contains the reviewed code. Confirm `/healthz` is healthy. Do not create the paid worker until its separate release/cost gate is approved.
9. Configure Supabase Auth redirect URLs, Meta webhook URL/verify token, Google Pub/Sub push audience/topic, Microsoft Graph notification URL, and OAuth redirect URIs to match the deployed API host.
10. Do not apply the un-reconciled Phase 35–44 migrations from Render pre-deploy commands. Database migration rollout remains a separate reviewed operation.

## Secret and environment ownership

- Shared non-secret defaults live in the `logistics-automation-shared` environment group.
- Secret placeholders are attached to the individual service definitions so Render prompts for them during initial Blueprint creation. `sync: false` is not used inside an environment group.
- `autoDeployTrigger: off` prevents an unreviewed Git push from automatically deploying. Enable deployments only after the code and migration review process is ready.
- The Render Blueprint does not create or replace the Supabase project. Supabase remains the system of record.

## Current deployment limitations

- The Dockerfile currently uses `npm install --omit=dev`; a package lockfile is not present. A lockfile generation attempt timed out in the build environment, so dependency installation is not yet fully reproducible. Add and verify `package-lock.json` before treating this as a final production deployment artifact, then change the Docker build to `npm ci --omit=dev`.
- The web service's Free plan is suitable only for limited staging/low-volume use and may sleep or have resource constraints. The background worker uses a paid Starter plan because it must run continuously.
- This Blueprint is configuration source, not a deployment. The currently connected Render services point to older/different repositories; do not sync or deploy until the reviewed Phase 99 source is pushed to the correct repository and the deployment target is confirmed.
