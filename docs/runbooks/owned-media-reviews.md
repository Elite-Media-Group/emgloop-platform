# Owned Media website reviews — setup and operation

Built 2026-12-14; Search Console evidence added 2026-12-15. Per-property AI reviews (SEO and AEO) at `/app/admin/owned-media/<property-key>`, with editable
change proposals that an Owner or Admin approves and opens as a **draft** pull request. Nothing merges or deploys.

## What a review uses, and what it never claims

| Evidence | Source | Stored? |
|---|---|---|
| Registry facts | `web_properties` row of this organization | reference only |
| GA4 aggregates (7 and 28 complete days) | the property's **bound** `ga4PropertyId`, read live through the existing read-only GA4 connection | reference + window only; values never stored or shown |
| Google Search evidence | the property's **bound** `searchConsoleSiteUrl`, read live through the organization's separate read-only Search Console connection, only when that exact site is in the connected account's Sites list with a readable permission: totals for the last 7 and 28 final days and the prior 28, top 25 pages and top 25 minimized queries (28 days) | references + windows only; values never stored or shown as metrics |
| Bing evidence | none — no Bing connector | recorded as a gap |
| AEO measurement | none — no query tests, citation observations or AI referral source. Search Console is Google Search, not answer-engine visibility | recorded as a gap |
| Source | the property's **verified** repository, pinned to the base branch head, ≤24 relevant files, secret-filtered, sent as untrusted input | paths + commit only |

The output contract refuses an answer that cites unsupplied evidence, rests an SEO/AEO finding on GA4 alone, claims
rankings, impressions, CTR, position or indexing on an item that does not cite a `search:` ref, states a GA4 or
Search Console figure that was not reported, claims **answer-engine visibility from any source** (Search Console
included), or makes an AEO finding without repository evidence.

Search Console limits every review states: Google web search only, final data (newest ~3 days excluded, Pacific
Time days), anonymized queries omitted, top rows only, page/query rows do not sum to totals, position is an average.
Queries that could identify a person (emails, phone-like or long digit runs, URLs, >100 characters) are dropped
before the model sees them; page rows outside the registered site are dropped. One review makes at most 6 Search
Analytics requests (one page each, ≤25 rows), sequentially, within a 25-second budget; each call has its own timeout.

## Authority

- Read reviews: `integrations:view` (Owner, Admin, Manager).
- Run a review, verify a mapping, create/edit/approve/open a change: `integrations:update` (Owner, Admin). The AI task
  admits only OWNER and ADMIN invokers.
- The organization always comes from the session. Another organization's property, review or proposal is not found.

## Setup, in order

1. **Migration** `20261214230000_owned_media_reviews` (three empty tables). Apply with the **Deploy Prisma Migrations**
   workflow. Until then the page lists properties and says reviews are not migrated.
2. **GitHub App** (a decision for Matt): create an App owned by the GitHub organization with repository permissions
   *Metadata: read*, *Contents: read & write*, *Pull requests: read & write*, nothing else, no webhooks. Install it on
   the site repositories only. Loop narrows every token to one repository; reviews use read-only tokens.
   Set server-only Netlify variables `LOOP_GITHUB_APP_ID` and `LOOP_GITHUB_APP_PRIVATE_KEY` (PEM, or base64 of it).
3. **Mapping**: run **Register Property Repository** (`dry_run: true` first). Its workflow file waits in
   `docs/pending-workflows/` until someone with workflow write access moves it into `.github/workflows/`; until then
   run the same script locally with `npm run register:property-repository`. Give it the organization slug, property key
   (pilot: `consumersupporthelp`), `owner/name`, the installation id and the base branch. Then press
   **Verify repository** on the property page: GitHub must confirm the installation belongs to the repository's owner
   and can read it, and the repository id is recorded. A repository or installation held by another organization is
   refused.
4. **AI activation**: add `owned_media.website.review` to `LOOP_AI_TASKS` (the organization must already be in
   `LOOP_AI_ORGANIZATIONS`), and record the activation/provider policy in `ai_controls` the same way as other tasks.
   Route: Claude Opus 5, INTERACTIVE lane, budget class `owned-media-review` (8 reviews/day).
5. **GA4**: the property's `ga4PropertyId` must be bound in the registry, and the GA4 connection must be connected.
6. **Search Console** (2026-12-15):
   - **Migration** `20261215000000_google_search_console_oauth_states` (constraint-only: lets `google_oauth_states`
     hold a `GOOGLE_SEARCH_CONSOLE` attempt). Until it is applied by **Deploy Prisma Migrations**, pressing Connect fails
     inside Postgres and nothing is stored.
   - **Google OAuth client** "EMG Loop Web" (no new client, no new secret): add the authorized redirect URI
     `https://app.emgloop.com/api/integrations/google-search-console/callback`; for a preview, the exact URI the Owned
     Media page shows under *Callback this deploy sends*. The Search Console API must be enabled on the project and
     `webmasters.readonly` allowed on the consent screen. (Loop never changes Google Cloud; these are manual.)
   - **Registry**: record each property's exact site with **Register Web Property** `--search-console-site`
     (`sc-domain:example.com` or `https://www.example.com/`). Pilot: Consumer Support Help.
   - **Connect** on Owned Media as an Owner/Admin with a Google account that has Owner, Full or Restricted access to
     those sites. The *Registered site bindings* list then shows, per property, whether that exact site is readable.
   - Keys: derived from `LOOP_GOOGLE_ANALYTICS_TOKEN_KEY` (HKDF, Search-Console-only labels). Rotating that key makes
     both stored credentials unopenable: reconnect both. Disconnect deletes Loop's copy only; Google is never asked to
     revoke (shared client), and Workspace disconnect skips its Google revoke for a known Search Console holder.

## Change lifecycle

`DRAFT` → (approve exact revision + hash, confirmed) → `APPROVED` → (open) → `OPENING` → `PR_OPENED`, or `FAILED`
(approval cleared). Any edit creates a new revision and clears approval. Approval and opening both re-check that
the base branch head still equals the pinned commit, the mapping is the same verified repository, every edit applies
exactly once, and the change includes a test edit. A moved base clears approval; re-pin (a new revision) and approve
again. The PR is one commit on a new `loop/owned-media/<id>-r<revision>` branch, opened as a draft. `.github/`,
secret-like paths, lockfiles and binaries are never changed. Every step writes an audit row.

**Previews never write to GitHub.** Opening a PR is refused outside the production deploy. A preview writing reviews
or proposals to the (shared production) database requires an explicit in-page authorization.
