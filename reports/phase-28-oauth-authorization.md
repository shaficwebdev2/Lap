# Phase 28 — OAuth authorization flow foundation

## Implemented
- Tenant-permission-gated Gmail and Microsoft Graph OAuth start endpoints.
- PKCE S256, cryptographically random state, ten-minute state expiry, one-time callback consumption and per-tenant/user/provider start rate limiting.
- AES-256-GCM encryption for the PKCE verifier with state-row-specific associated data.
- Fixed provider authorization/token/profile endpoints, bounded timeouts/responses, verified account email, refresh-token requirement and encrypted credential persistence.
- Integration reservation/activation through existing tenant-scoped RPCs.
- Review UI OAuth connect buttons and safe callback notices.

## Verification
- Unit tests cover Google and Microsoft authorization URLs, PKCE state storage, callback code exchange, credential encryption, provider denial and rate limiting.
- No live provider OAuth journey was run: client IDs/secrets, registered redirect URIs and account-owner consent require provider-console setup.
