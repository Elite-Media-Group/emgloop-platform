import { redirect } from 'next/navigation';
import { requireWorkspaceSession } from '../../../../../workspaces/guard';
import { CONNECT_PATH, parseAuthorization, uniqueParam } from '../../../../../connector/config';
import { registeredResourceClient } from '../../../../../connector/personal-config';
import { connectorAuth } from '../../../../../connector/runtime';
import { PageHead, LoopPage, StateBlock } from '../../../_loop-os/record';
export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;
export default async function Authorize({ searchParams }: { searchParams: Query }) {
  const params = new URLSearchParams();
  for (const [k,v] of Object.entries(searchParams)) if (typeof v === 'string') params.append(k,v); else if (v) for (const item of v) params.append(k,item);
  const config = registeredResourceClient(uniqueParam(params,'client_id'),uniqueParam(params,'resource'));
  const parsed = config && parseAuthorization(params, config, config.redirectUri);
  const session = await requireWorkspaceSession(CONNECT_PATH + '/authorize?' + params.toString());
  if (!config || !parsed || !config.allowedUsers.includes(session.userId) || !(config.personal ? session.systemRole === 'OWNER' : ['OWNER','ADMIN'].includes(session.systemRole))) {
    return <LoopPage><PageHead title="ChatGPT connection" trail={[]} /><StateBlock kind="denied" title="Connection unavailable" body="This request is invalid or your account is not enabled for EMG Loop Connect." /></LoopPage>;
  }
  const validatedQuery = params.toString();
  async function consent(form: FormData) {
    'use server';
    const current = await requireWorkspaceSession();
    const params = new URLSearchParams(validatedQuery);
    const config = registeredResourceClient(uniqueParam(params,'client_id'),uniqueParam(params,'resource'));
    const request = config && parseAuthorization(params, config, config.redirectUri);
    if (!config || !request || !config.allowedUsers.includes(current.userId) || current.userId !== session.userId || current.organizationId !== session.organizationId || !(config.personal ? current.systemRole === 'OWNER' : ['OWNER','ADMIN'].includes(current.systemRole))) return;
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
    <p>{config.expanded ? "Authorize business operational reads: team, CRM record IDs/status, integration, marketplace, creator, work, workflows, own booking and meeting status, contact center counts, and own accounting snapshot. Supported CRM tag, work comment, workflow pause, and booking publication changes require separate human approval. Credentials, raw caller records, transcripts, health and banking details are excluded." : config.personal ? "Authorize your registered private personal bridge for restricted, aggregate-only Loop reads. No health records, payment-card details, free-text records or write operations are included." : "Allow ChatGPT to use the enabled Loop tools under your own account and current permissions."} Access renews automatically while the connection remains active; you may revoke it at any time.</p>
    {config.communications&&<p>Also authorize ChatGPT to read your own Telegram business follow-up summaries and Teams/Telegram connection status. Loop AI-triage content consent is still separately required. Summaries may contain business names and commitments; raw messages, private or unclassified conversations, and other employees’ data are excluded. No Teams message reader or chat sending is enabled.</p>}
    <p>{(!config.personal || config.expanded) && "Supported write actions require separate approval inside Loop. "}No other member’s account is connected by this choice.</p>
    <form action={consent}><button className="loop-btn loop-btn--primary" name="decision" value="allow">Authorize ChatGPT</button>{' '}<button className="loop-btn" name="decision" value="deny">Cancel</button></form>
  </LoopPage>;
}
