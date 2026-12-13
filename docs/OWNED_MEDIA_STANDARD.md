# EMG Unified Owned Media & Intelligence Standard — v1

Effective 2026-12-13. Applies to all existing and new EMG-owned public properties. Existing launches continue in parallel.

## Release contract
- Property-specific GA4 destination, correct GTM container where applicable; consent and production-only tracking; no duplicate views or private data.
- Verify Search Console and Bing ownership, sitemap acceptance and live analytics separately. Source code alone is not evidence of data reception.
- Automatically maintain canonical HTTPS sitemap URLs; exclude private, thin, duplicate, unfinished and noindex pages. Validate schema against property content. Submit only eligible changed URLs via IndexNow.
- Verify search/answer crawler identity using supported provider mechanisms; robots.txt is guidance, not enforcement. Never blanket-block foreign countries. Rate-limit abusive patterns with monitoring and rollback. Keep public content CDN-cacheable.
- Use GitHub organization source of truth, Netlify deployment validation and least privilege. No production credential exposure. Keep consumer personal data separate from Loop. Aggregate metrics, do not ingest raw request logs into Neon. Preserve existing auth, consent and buyer routing.
- Health/Care/Schools/Families and child-oriented properties require property-specific privacy review; never send sensitive queries, children data, health data, identifiers or private planner data to analytics. No ad personalization on sensitive properties.
- Build checks start in report-only mode; resolve existing errors before enforcing gates. Document exceptions, owners and evidence.
- Do not claim integration or production verification until tests and live source evidence pass. Missing data is null, never fabricated zero.

## Seven intelligence modules
Traffic: country and channel sessions, Netlify request categories, verified crawlers, abuse, qualified domestic demand. Distinguish GA sessions, requests and verified people.
Content: search impressions/clicks, CTR, geographic gaps, content quality, internal links, indexed versus eligible URLs.
AEO: documented query tests, observed citations, AI referrals and crawler activity as separate measures.
Cross-property: relevant referrals and aggregate market-level opportunities, no identity joins.
Buyer: buyer coverage by vertical and market, unmet qualified demand, rejection/return reason; no fabricated coverage.
Revenue: CallGrid billable outcomes reconciled to buyers, QuickBooks collected revenue and cost, gross profit per 1000 sessions, revenue per indexed page, geographic performance. No mixing billed and collected.
Infrastructure: bandwidth, edge/function invocations, Neon compute/transfer/storage, object storage, AI spend, error and abuse alerts.
## Baseline and rollout
Use 7-day initial and 28-day rolling baselines; compare like periods and sources. Require timestamps, source, property, grain and completeness in every metric. Keep observations separate from recommendations. Changes reversible; begin with CSH, then all owned properties and future templates. Avoid unnecessary cost and do not delay existing launches.
