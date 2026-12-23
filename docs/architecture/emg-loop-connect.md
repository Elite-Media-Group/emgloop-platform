# EMG Loop Connect — proposed private ChatGPT integration

**Status: foundation only; not deployed.** The requested scope is operational access to the
existing EMG Loop modules and separate connections for two authorized owners. This PR adds
a transport-independent operation gateway with isolated tests, not a public API,
OAuth provider, or installed plugin. No production permissions are changed.

## Target architecture

EMG Loop remains the system of record and auth authority. The remote MCP server
belongs with the actual deployable, apps/web, not the dead apps/api stub.
Use an OAuth 2.1-compatible authorization server integrated with the existing Loop
login and membership system, rather than a second web session mechanism or a shared
owner credential. Use a mature implementation; review hosting/provider selection
before enabling it. MCP authorization reference:
https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization

- Authorization code + S256 PKCE; validate exact registered callback URLs and
  client identity. Publish protected-resource and authorization-server discovery.
- Audience-bind short-lived access tokens to the exact MCP resource. Use rotating
  offline refresh grants, single-use code exchanges, replay detection and grant
  revocation. Persist only hashed opaque token material where applicable; never
  log credentials or include them in plugin assets.
- Each user authorizes separately through the existing Loop login. Derive org/user
  and active membership on the server, re-check membership and current permissions
  for every tool invocation, including scheduled actions. Disabled membership,
  explicit deny, expired/revoked grant or wrong audience must fail closed.
- Provide a per-user Connection screen showing client label, grants, creation,
  last use, status, revoke action. Admins can revoke organization integrations
  within existing authority, but cannot use or export another user's grant.
- Each authorized owner install the same private plugin and authenticate independently.
  Never infer a shared workspace or publish company data to make sharing work.
  If separate personal ChatGPT accounts are not shareable via workspace controls,
  use the approved private installation route for each against the same server.
- Keep API endpoints disabled until auth, migrations, permission and cross-tenant
  integration tests have passed. Do not treat a successful manifest upload as
  verification of a live connection.

## Operational rollout

Build explicit, versioned MCP operations backed by the same domain service and
authority as the corresponding UI. All operations in the table are proposed
capability groups, not installed tools. Inventory actual pages and server actions
per module, preserving role/record-level checks and special grant tables.

| Group | Examples of intended scope |
|---|---|
| Home, intelligence, analytics | Current source coverage, reports, evidence and decisions |
| CRM and work | Search/get records, create/update customers and opportunities, manage assignments and workflows |
| Contact Center | Seat and buyer configuration, DIDs, reports, intake and call workflows |
| Talent / creator | Creator profiles, partnership pipeline, approved campaign actions |
| Money / marketplace | Reporting, buyer/publisher management, financial proposals and tracked approvals |
| Booking / calendar / notetaker | Own authorized calendars, meetings and permitted meeting records |
| Integration and administration | Status, approved configuration, invitations, users, role management, audit |
| Employee tools | Only the connected person's authorized mailbox and work state |

Full access means full **existing authorized operating capability**, not cross-tenant
access, impersonation, credentials, unrestricted SQL/HTTP proxying, arbitrary code,
or destructive admin bypass. Preserve separate employee-mail, creator and identity
authority. For each operation: exact resource/action and record scope, strict input
schema, output minimization, bounded pagination, domain validation, source evidence,
audit and idempotency. Start with read tools and add writes after service-by-service
review. The gateway introduced here requires server-issued, one-time approval for
all writes as a conservative initial default; later policy changes need review.

Approve in Loop using the actor's browser session, exact normalized operation
arguments and connection identity; bind to a short expiration and operation version.
The approval is consumed atomically, never set by a client flag. The domain service
must recheck authority at the point of mutation, preserve transactional audit and
idempotency, and report outcome accurately. The gateway alone does not implement
these storage and concurrency guarantees.

## Delivery gates

1. Review gateway foundation. Confirm OAuth provider/hosting and connection model.
2. Implement durable grants, OAuth discovery, token lifecycle, revocation and
   human-approval records in the repository layer. Review migration via the
   existing manual Prisma workflow; no production migration from an HTTP route.
3. Implement the actual authenticated MCP transport and domain operation registry.
   Test malformed requests, issuer/audience, refresh replay, expiry, revocation,
   explicit denial, cross-tenant IDs, role downgrade, approval replay, concurrent
   use, sensitive output redaction and idempotent retries.
4. Deploy only through existing review gates. Verify in staging with two distinct
   identities and test tenant data. Verify OAuth refresh after access-token expiry
   with the actual ChatGPT client; verify revoked grants fail on live requests.
5. Package the private plugin using the verified endpoint and transport, then
   connect Each authorized owner separately. Confirm sharing audience and ability to
   invoke a nonmutating live tool in both accounts. Expand the module inventory
   until coverage is complete; report remaining unsupported operations.

No existing production schema changes, app routes, new dependencies, or deployment
changes are included in this gateway foundation.
