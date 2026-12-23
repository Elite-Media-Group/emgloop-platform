# Private personal-account EMG Loop adapter — commissioning candidate

This is a source template for two separately owned private Sites, NOT a shared plugin or a public submission. Each owner needs their own Site origin, random distinct public client ID, and random AES-256 vault key stored as a native runtime secret. No credentials are committed. The Site uses its platform-verified user ID and AES-GCM encrypted persistent credentials, and Loop binds grants to the exact registered client, resource, callback and owner. Do not enable sharing of either Site.

## Commissioning
1. Deploy this branch to isolated staging; run existing connector and new bridge tests, including actual callback through the Site, separate owners, cross-client replay rejection, token renewal and one-owner revocation. The Worker currently pins the production issuer; change to exact staging issuer in a separate test copy, never pass it as a tool input.
2. Create each owner-private Site within that owner's own ChatGPT account, using the same Worker source. Declare D1 binding DB and MCP capability, apply the schema migration with the Sites hosting workflow. Set native runtime variables LOOP_CLIENT_ID, LOOP_SITE_ORIGIN (exact origin without slash), LOOP_VAULT_KEY (32 random bytes base64url without padding; unique per Site). No tokens in browser code or chat.
3. On Loop configure LOOP_PERSONAL_BRIDGE_CLIENTS as a JSON array of one or two objects with keys clientId, redirectUri and userId. Each redirect must be the owner's exact HTTPS Site origin + /loop/callback; each user ID must be one of the existing explicit Loop owner allowlist. A single owner may be commissioned first; add the other only when their independent Site is ready. Set LOOP_PERSONAL_BRIDGE_ENABLED=true only after the staging gate. Leave LOOP_CONNECT_ENABLED unchanged. The personal audience cannot use the direct MCP tools.
4. Publish privately, install each canonical Site plugin and authorize via the private Site. Check status, totals against Loop, access-token expiry and revocation; revoke test grants and remove environment config to roll back if needed.
5. Verify real tool invocation separately on desktop and iPhone on both accounts. Mobile surfaces may not support this app; do not claim verification without actual calls.

Only four bounded reads are exposed: connection status, team record count, integration record count, and aggregate marketplace financial totals. No individual caller or customer data, payment-card data, records with free text, arbitrary proxying, or write operations. Broader operational access needs its own privacy review and typed projections. A lost refresh response or stuck lock fails closed; reconnect and revoke old grants in Loop.

### Isolated callback integration check
Run from the repository root with an existing disposable local PostgreSQL database named `connector_test` (schema generated), never production:
```bash
DATABASE_URL=<local-test-connection> NODE_PATH="$PWD/node_modules/next/dist/compiled" node --conditions=react-server --import tsx integrations/emg-personal-site/bridge-postgres.integration.mjs
```
The harness invokes both real Worker callback handlers and real Loop token/API routes against isolated PostgreSQL, without contacting production. It verifies both owners, wrong state/site identity rejection, all four aggregate reads, actual token rotation and independent revocation. It seeds synthetic grant codes rather than exercising the human browser consent screen. Hosted browser consent, mobile invocation and live refresh still require commissioning.

## Hosted browser compatibility
Sites dispatch can forward an internal URL to the Worker. The configured HTTPS Site origin is the only source of callback/redirect URLs, never the forwarded host. Authorization start requires a short-lived encrypted form proof bound to the authenticated Site user, rejects cross-origin submissions, and allows absent/null browser Origin only with that proof. Deploy the updated Worker privately in both owner accounts; no callback, client ID, vault key, or sharing change is required.
