// POST /api/integrations/google-search-console/disconnect -- remove the organization's Search Console credential.
//
// Deletes Loop's sealed copy only. Google is deliberately NOT asked to revoke: the OAuth client is shared with
// Google Workspace and GA4, and a Google revoke could end those grants as well. Same-origin, session-bound, and
// authorized by `integrations:update` inside the service. The GA4 credential is a separate row and is untouched.

import { getSessionBinding } from '../../../../../auth/auth';
import { loginPathFor } from '../../../../../auth/landing';
import { OWNED_MEDIA_PATH } from '../../../../../google-analytics/google-analytics-runtime';
import {
  googleSearchConsole,
  googleSearchConsoleEnvironment,
  sameTrustedSearchConsoleOrigin,
  searchConsoleReturnPath,
} from '../../../../../google-search-console/google-search-console-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;
const redirectTo = (location: string) => new Response(null, { status: 303, headers: { ...NO_STORE, location } });

export async function POST(request: Request): Promise<Response> {
  const bound = await getSessionBinding();
  if (!bound) return redirectTo(loginPathFor(OWNED_MEDIA_PATH));
  const env = googleSearchConsoleEnvironment();
  if (!sameTrustedSearchConsoleOrigin(request, env)) return redirectTo(searchConsoleReturnPath(env.origin.ok ? 'WRONG_ORIGIN' : 'ORIGIN_UNAVAILABLE'));
  try {
    const outcome = await googleSearchConsole(env).disconnect({ organizationId: bound.session.organizationId, userId: bound.session.userId, name: bound.session.name });
    return redirectTo(searchConsoleReturnPath(outcome));
  } catch {
    return redirectTo(searchConsoleReturnPath('FAILED'));
  }
}
