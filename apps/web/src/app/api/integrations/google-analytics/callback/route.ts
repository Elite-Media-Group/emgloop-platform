// GET /api/integrations/google-analytics/callback -- the GA4 connection's one redirect URI.
//
// Registered on the shared Google OAuth client as exactly:
//   production  https://app.emgloop.com/api/integrations/google-analytics/callback
//   preview     https://<the deploy's Netlify alias>/api/integrations/google-analytics/callback
//
// The state is consumed once, in the SAME session that started it, before anything else; the code is
// exchanged server-side with the PKCE verifier; only a grant of exactly analytics.readonly with offline
// access is sealed and stored. Nothing -- not the organization, the person or the return page -- is taken
// from the query string, and the response never contains a token, a code or Google's text.

import { getSessionBinding } from '../../../../../auth/auth';
import { loginPathFor } from '../../../../../auth/landing';
import { googleAnalytics, ownedMediaReturnPath } from '../../../../../google-analytics/google-analytics-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;
const redirectTo = (location: string) => new Response(null, { status: 303, headers: { ...NO_STORE, location } });

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const bound = await getSessionBinding();
  // The attempt belongs to a session; without one it cannot be honoured. Sign in and start again.
  if (!bound) return redirectTo(loginPathFor(ownedMediaReturnPath('STATE_INVALID')));
  try {
    const outcome = await googleAnalytics().completeConnect(
      { organizationId: bound.session.organizationId, userId: bound.session.userId, name: bound.session.name, sessionId: bound.sessionId },
      { state: url.searchParams.get('state'), code: url.searchParams.get('code'), error: url.searchParams.get('error') },
    );
    return redirectTo(ownedMediaReturnPath(outcome));
  } catch {
    return redirectTo(ownedMediaReturnPath('FAILED'));
  }
}
