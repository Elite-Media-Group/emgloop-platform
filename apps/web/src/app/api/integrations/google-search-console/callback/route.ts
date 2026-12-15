// GET /api/integrations/google-search-console/callback -- the Search Console connection's one redirect URI.
//
// Registered on the shared Google OAuth client ("EMG Loop Web") as exactly:
//   production  https://app.emgloop.com/api/integrations/google-search-console/callback
//   preview     https://<the deploy's Netlify alias>/api/integrations/google-search-console/callback
//
// The state is consumed once, in the SAME session that started it, before anything else; the code is exchanged
// server-side with the PKCE verifier; only a grant of exactly webmasters.readonly with offline access is sealed
// and stored. Nothing -- not the organization, the person or the return page -- is taken from the query string,
// and the response never contains a token, a code or Google's text.

import { getSessionBinding } from '../../../../../auth/auth';
import { loginPathFor } from '../../../../../auth/landing';
import { googleSearchConsole, searchConsoleReturnPath } from '../../../../../google-search-console/google-search-console-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;
const redirectTo = (location: string) => new Response(null, { status: 303, headers: { ...NO_STORE, location } });

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const bound = await getSessionBinding();
  if (!bound) return redirectTo(loginPathFor(searchConsoleReturnPath('STATE_INVALID')));
  try {
    const outcome = await googleSearchConsole().completeConnect(
      { organizationId: bound.session.organizationId, userId: bound.session.userId, name: bound.session.name, sessionId: bound.sessionId },
      { state: url.searchParams.get('state'), code: url.searchParams.get('code'), error: url.searchParams.get('error') },
    );
    return redirectTo(searchConsoleReturnPath(outcome));
  } catch {
    return redirectTo(searchConsoleReturnPath('FAILED'));
  }
}
