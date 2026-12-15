// POST /api/integrations/google-search-console/connect -- start the organization's read-only Search Console
// connection.
//
// The organization, person and session come from the signed session only. The form must be posted from this
// deploy's own trusted origin, and outside production it must carry the person's explicit authorization to write
// the encrypted credential to the database this deploy uses (shared with production). A single-use, session-bound
// state with a PKCE challenge is recorded, then the person is sent to Google's consent screen for
// webmasters.readonly only -- no other scope, no incremental accumulation. Every refusal returns with a code.

import { getSessionBinding } from '../../../../../auth/auth';
import { loginPathFor } from '../../../../../auth/landing';
import { OWNED_MEDIA_PATH, connectNeedsDatabaseAuthorization } from '../../../../../google-analytics/google-analytics-runtime';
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
  if (!env.origin.ok) return redirectTo(searchConsoleReturnPath('ORIGIN_UNAVAILABLE'));
  if (!sameTrustedSearchConsoleOrigin(request, env)) return redirectTo(searchConsoleReturnPath('WRONG_ORIGIN'));
  if (connectNeedsDatabaseAuthorization()) {
    let authorized = false;
    try {
      authorized = (await request.formData()).get('authorizeDatabaseWrite') === 'yes';
    } catch {
      authorized = false;
    }
    if (!authorized) return redirectTo(searchConsoleReturnPath('DATABASE_AUTHORIZATION_REQUIRED'));
  }
  try {
    const result = await googleSearchConsole(env).beginConnect({
      organizationId: bound.session.organizationId,
      userId: bound.session.userId,
      name: bound.session.name,
      sessionId: bound.sessionId,
    });
    return redirectTo(result.kind === 'redirect' ? result.url : searchConsoleReturnPath(result.outcome));
  } catch {
    return redirectTo(searchConsoleReturnPath('FAILED'));
  }
}
