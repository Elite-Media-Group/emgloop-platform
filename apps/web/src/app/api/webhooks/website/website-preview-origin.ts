// Preview/deploy-specific Netlify hosts are never production telemetry sources.
// The production registry still authorizes every other browser delivery and the
// signed server tier still verifies its signature. This fast refusal prevents
// stale SDK copies from turning a known-denied preview request into database reads
// and connection-diagnostic writes.
export function refusePreviewBrowserDelivery(input: {
  tier: 'BROWSER' | 'SIGNED';
  isProduction: boolean;
  originHost: string;
}): Response | null {
  if (
    input.tier !== 'BROWSER' ||
    !input.isProduction ||
    !/--[^.]+\.netlify\.app$/i.test(input.originHost)
  ) return null;
  return Response.json({
    ok: false,
    error: 'ingest-rejected',
    mode: 'browser-ingest',
    reason: 'DOMAIN_NOT_ALLOWED',
  }, { status: 401 });
}
