# EMG Loop Connect: initial implementation commissioning

**Draft candidate, disabled by default. Do not install against production until review, migration, staging verification and owner authorization are complete.** The implementation adds the existing Loop login as consent UI, a narrowly scoped fixed-client OAuth grant, a stateless official MCP SDK transport, an owner allowlist and initial tools. It does not replace Loop's browser session or grant permissions to other tenants.

## Configuration and owner-controlled deployment

1. Review the code, lockfile, authorization flows and migration with the platform owner. This is a narrowly scoped first-party OAuth implementation, not a completed general OAuth authorization provider. Security review must include simultaneous refresh, replay, account disablement, expiry, client and audience binding, the deployed login/consent path, origin enforcement, rate limits and token redaction. Test on isolated staging data. Do not enable until these gates pass.
2. Owner merges the reviewed draft and dispatches the existing **Deploy Prisma Migrations** workflow against the intended environment (not from a route). Confirm the new migration in the ledger, and verify the web deployment. Existing login remains unchanged.
3. Set server-only environment variables on the chosen deployment. Example values below are illustrative except the production origin, which is the canonical origin in netlify.toml:
   - `LOOP_CONNECT_ENABLED=false` until commissioning is complete.
   - `LOOP_CONNECT_ORIGIN=https://app.emgloop.com` for production; use the exact staging origin for staging.
   - `LOOP_CONNECT_CLIENT_ID`: generated public client ID, 12–128 URL-safe characters. It is not a password; use the same client ID in both ChatGPT connections.
   - `LOOP_CONNECT_ALLOWED_USER_IDS`: comma-separated actual Loop User IDs for explicitly approved owners; never use role alone as the allowlist.
4. Confirm `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource/api/connector/mcp` both publish the exact issuer and resource, and unauthenticated POST to `/api/connector/mcp` returns 401 with OAuth challenge. The callback registered for the fixed public client is https://chatgpt.com/connector_platform_oauth_redirect (stable URI with issuer response identification). Authorization uses code + S256 PKCE, no shared client password. Access token TTL is 15 minutes; refresh rotates and extends an idle grant by 180 days; a consumed refresh token replay revokes its grant. Tokens are stored hashed.
5. Each owner adds the same MCP endpoint as an OAuth custom app in their own eligible ChatGPT account, using the provided client ID and token endpoint authentication method `none`. Do not publish organizational data or an app listing in order to share access. Verify host support for this fixed public-client method and callback before connecting. If the two accounts cannot install custom apps, use a shared authorized workspace or a separately approved distribution path. No account is entitled to use an app merely because another account installed it.
6. Complete separate Loop consent as each owner. Validate successful use of connection status under each identity. Compare a small read with its Loop UI. After access token expiration confirm ChatGPT refreshes successfully; revoke one grant from Connections → EMG Loop Connect and prove that only that account loses access. Revoke any commissioning/test grants afterward.
7. Configure edge rate limits for anonymous token exchanges, authorization and authenticated tool endpoints. Verify authorization failures and redaction in logs. Enable only for the two approved users after sign-off.

## Initial tool inventory

- Verify connection; list team; search CRM customer summaries; list integration status.
- Read recent marketplace call summaries and bounded financial totals (reported values and coverage, not provider reconciliation).
- List organization work types and creator roster.
- Propose and execute a single customer pipeline status change after explicit approval in the authenticated Loop connection screen. Approvals are single-use, expire in 10 minutes, and bind the connection and exact operation arguments. The canonical CRM repository performs the mutation and its domain audit. If the execution result is uncertain, inspect the target before retrying.

Remaining: expand real typed operations for complete contact-center administration, booking, notetaker, full CRM and Work OS, creator campaign actions, money and integration writes, and administration. Only capabilities present in tools/list are exposed. No raw SQL, arbitrary HTTP, credential extraction, payment execution, sending as another user, or unrestricted catch-all action. The existing platform authorizations govern each added adapter.

## Rollback

Turn `LOOP_CONNECT_ENABLED=false` and redeploy, which refuses new token requests and existing bearer requests. Each user can also revoke their own active grant. Preserve the migration and audit history; never delete credentials or audit history by ad hoc SQL. Rotate/revoke affected connections if credentials or approvals may have been compromised.
