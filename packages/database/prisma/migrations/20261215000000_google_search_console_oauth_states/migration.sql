-- Allow a single Search Console capability only on the Search Console return path (Owned Media, 2026-12-15).
--
-- CONSTRAINT-ONLY. No table, column or row changes. The two CHECKs are redefined exactly as
-- 20261214202500_google_analytics_oauth_states left them, plus ONE new pair:
--   returnTo 'GOOGLE_SEARCH_CONSOLE' with capabilities exactly ARRAY['google_search_console'].
-- Every row the previous constraints admitted is still admitted, so this cannot fail on existing data.
-- Without it, starting a Search Console connect fails inside Postgres (the same failure GA4 hit on 2026-12-14).
ALTER TABLE "google_oauth_states"
  DROP CONSTRAINT "google_oauth_states_capabilities_check",
  DROP CONSTRAINT "google_oauth_states_shape_check",
  ADD CONSTRAINT "google_oauth_states_capabilities_check" CHECK (
    "capabilities" IS NOT NULL AND (
      ("returnTo" = 'GOOGLE_ANALYTICS' AND "capabilities" = ARRAY['google_analytics']::TEXT[])
      OR ("returnTo" = 'GOOGLE_SEARCH_CONSOLE' AND "capabilities" = ARRAY['google_search_console']::TEXT[])
      OR (
        "returnTo" IN ('ONBOARDING', 'CONNECTIONS')
        AND cardinality("capabilities") BETWEEN 1 AND 5
        AND "capabilities" <@ ARRAY['gmail', 'calendar', 'drive', 'booking', 'meet']::TEXT[]
        AND cardinality(array_positions("capabilities", 'gmail')) <= 1
        AND cardinality(array_positions("capabilities", 'calendar')) <= 1
        AND cardinality(array_positions("capabilities", 'drive')) <= 1
        AND cardinality(array_positions("capabilities", 'booking')) <= 1
        AND cardinality(array_positions("capabilities", 'meet')) <= 1
      )
    )
  ),
  ADD CONSTRAINT "google_oauth_states_shape_check" CHECK (
    "stateHash" ~ '^[0-9a-f]{64}$'
    AND "nonceHash" ~ '^[0-9a-f]{64}$'
    AND "returnTo" IN ('ONBOARDING', 'CONNECTIONS', 'GOOGLE_ANALYTICS', 'GOOGLE_SEARCH_CONSOLE')
    AND "expiresAt" > "createdAt"
    AND ("consumedAt" IS NULL OR "consumedAt" >= "createdAt")
  );
