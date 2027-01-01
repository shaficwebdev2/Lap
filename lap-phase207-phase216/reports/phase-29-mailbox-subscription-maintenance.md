# Phase 29 — mailbox push subscriptions and renewal

## Implemented
- Gmail OAuth callback creates a Gmail `watch` using the configured Pub/Sub topic and stores the initial history cursor and watch expiry inside encrypted credentials.
- Microsoft Graph OAuth callback creates an Inbox message subscription, persists the exact subscription ID/expiry and encrypts its `clientState`.
- Background worker checks active email integrations every 15 minutes in rotating pages of 100. Gmail watches renew 24 hours before expiry; Graph subscriptions renew 12 hours before expiry.
- Existing per-integration credential lease serializes subscription renewal against token refresh.
- Gmail renewal preserves the previous history cursor to avoid skipping unsynchronized messages. A manually provisioned Gmail connection initializes its cursor only when no cursor exists.
- Graph webhook lookup uses `graph_subscription_id`, not the mailbox email address.

## Required environment
- `GMAIL_PUBSUB_TOPIC`, `GMAIL_PUBSUB_AUDIENCE`, `GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL`
- `MICROSOFT_GRAPH_NOTIFICATION_URL`
- Registered OAuth redirect URIs and provider client credentials

## Verification and limits
- Provider adapters are covered with mocked responses and bounded request tests.
- No real provider account or subscription was created. Pub/Sub topic IAM, OIDC push configuration, public HTTPS endpoint validation and end-to-end mailbox delivery remain external verification tasks.
