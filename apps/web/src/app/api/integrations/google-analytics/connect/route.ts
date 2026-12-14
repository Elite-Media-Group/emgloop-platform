// POST /api/integrations/google-analytics/connect -- start the organization's read-only GA4 connection.
//
// The organization, person and session come from the signed session only. The form must be posted from
// this deploy's own trusted origin (the one its callback is registered at), and outside production it must
// carry the person's explicit authorization to write the encrypted credential to the database this deploy
// uses. A single-use, session-bound state with a PKCE challenge is recorded, then the person is sent to
// Google's consent screen for analytics.readonly only. Every refusal returns to Owned Media with a code.

import { getSessionBinding } from '../../../../../auth/auth';
import { loginPathFor } from '../../../../../auth/landing';
import {
  OWNED_MEDIA_PATH,
  connectNeedsDatabaseAuthorization,
  googleAnalytics,
  googleAnalyticsEnvironment,
  ownedMediaReturnPath,
  sameTrustedOrigin,
} from '../../../../../google-analytics/google-analytics-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;
const redirectTo = (location: string) => new Response(null, { status: 303, headers: { ...NO_STORE, location } });

export async function POST(request: Request): Promise<Response> {
  const bound = await getSessionBinding();
  if (!bound) return redirectTo(loginPathFor(OWNED_MEDIA_PATH));
  const env = googleAnalyticsEnvironment();
  if (!env.origin.ok) return redirectTo(ownedMediaReturnPath('ORIGIN_UNAVAILABLE'));
  if (!sameTrustedOrigin(request, env)) return redirectTo(ownedMediaReturnPath('WRONG_ORIGIN'));
  if (connectNeedsDatabaseAuthorization()) {
    let authorized = false;
    try {
      authorized = (await request.formData()).get('authorizeDatabaseWrite') === 'yes';
    } catch {
      authorized = false;
    }
    if (!authorized) return redirectTo(ownedMediaReturnPath('DATABASE_AUTHORIZATION_REQUIRED'));
  }
  try {
    const result = await googleAnalytics(env).beginConnect({
      organizationId: bound.session.organizationId,
      userId: bound.session.userId,
      name: bound.session.name,
      sessionId: bound.sessionId,
    });
    return redirectTo(result.kind === 'redirect' ? result.url : ownedMediaReturnPath(result.outcome));
  } catch {
    return redirectTo(ownedMediaReturnPath('FAILED'));
  }
}
