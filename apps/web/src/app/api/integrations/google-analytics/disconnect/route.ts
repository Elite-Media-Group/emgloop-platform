// POST /api/integrations/google-analytics/disconnect -- remove the organization's GA4 credential.
//
// Deletes Loop's sealed copy only. Google is deliberately NOT asked to revoke: the OAuth client is shared
// with Google Workspace, and a Google revoke would end that grant as well. Same-origin, session-bound, and
// authorized by `integrations:update` inside the service.

import { getSessionBinding } from '../../../../../auth/auth';
import { loginPathFor } from '../../../../../auth/landing';
import {
  OWNED_MEDIA_PATH,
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
  if (!sameTrustedOrigin(request, env)) return redirectTo(ownedMediaReturnPath(env.origin.ok ? 'WRONG_ORIGIN' : 'ORIGIN_UNAVAILABLE'));
  try {
    const outcome = await googleAnalytics(env).disconnect({ organizationId: bound.session.organizationId, userId: bound.session.userId, name: bound.session.name });
    return redirectTo(ownedMediaReturnPath(outcome));
  } catch {
    return redirectTo(ownedMediaReturnPath('FAILED'));
  }
}
