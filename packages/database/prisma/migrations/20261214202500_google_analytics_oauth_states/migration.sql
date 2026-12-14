-- Allow a single GA4 capability only on the GA4 return path.
ALTER TABLE "google_oauth_states"
  DROP CONSTRAINT "google_oauth_states_capabilities_check",
  DROP CONSTRAINT "google_oauth_states_shape_check",
  ADD CONSTRAINT "google_oauth_states_capabilities_check" CHECK (
    "capabilities" IS NOT NULL AND (
      ("returnTo" = 'GOOGLE_ANALYTICS' AND "capabilities" = ARRAY['google_analytics']::TEXT[])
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
    AND "returnTo" IN ('ONBOARDING', 'CONNECTIONS', 'GOOGLE_ANALYTICS')
    AND "expiresAt" > "createdAt"
    AND ("consumedAt" IS NULL OR "consumedAt" >= "createdAt")
  );
