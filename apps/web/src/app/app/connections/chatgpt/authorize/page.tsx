import { redirect } from 'next/navigation';
import { requireWorkspaceSession } from '../../../../../workspaces/guard';
import { connectConfig, CONNECT_PATH, parseAuthorization } from '../../../../../connector/config';
import { connectorAuth } from '../../../../../connector/runtime';
import { PageHead, LoopPage, StateBlock } from '../../../_loop-os/record';
export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;
export default async function Authorize({ searchParams }: { searchParams: Query }) {
  const config = connectConfig();
  const params = new URLSearchParams();
  for (const [k,v] of Object.entries(searchParams)) if (typeof v === 'string') params.append(k,v); else if (v) for (const item of v) params.append(k,item);
  const parsed = config && parseAuthorization(params, config);
  const session = await requireWorkspaceSession(CONNECT_PATH + '/authorize?' + params.toString());
  if (!config || !parsed || !config.allowedUsers.includes(session.userId) || !['OWNER','ADMIN'].includes(session.systemRole)) {
    return <LoopPage><PageHead title="ChatGPT connection" trail={[]} /><StateBlock kind="denied" title="Connection unavailable" body="This request is invalid or your account is not enabled for EMG Loop Connect." /></LoopPage>;
  }
  const validatedQuery = params.toString();
  async function consent(form: FormData) {
    'use server';
    const current = await requireWorkspaceSession();
    const config = connectConfig();
    const request = config && parseAuthorization(new URLSearchParams(validatedQuery), config);
    if (!config || !request || !config.allowedUsers.includes(current.userId) || current.userId !== session.userId || current.organizationId !== session.organizationId || !['OWNER','ADMIN'].includes(current.systemRole)) return;
    const target = new URL(request.redirectUri);
    target.searchParams.set('state', request.state);
    target.searchParams.set('iss', config.issuer);
    if (form.get('decision') === 'allow') {
      const code = await connectorAuth.issueCode({ organizationId: current.organizationId, userId: current.userId }, request);
      if (!code) return;
      target.searchParams.set('code', code);
    } else target.searchParams.set('error', 'access_denied');
    redirect(target.toString());
  }
  return <LoopPage><PageHead title="Authorize EMG Loop Connect" trail={[]} subtitle={session.email} />
    <p>Allow ChatGPT to use the enabled Loop tools under your own account and current permissions. Access renews automatically while the connection remains active; you may revoke it at any time.</p>
    <p>Supported write actions require separate approval inside Loop. No other member’s account is connected by this choice.</p>
    <form action={consent}><button className="loop-btn loop-btn--primary" name="decision" value="allow">Authorize ChatGPT</button>{' '}<button className="loop-btn" name="decision" value="deny">Cancel</button></form>
  </LoopPage>;
}
