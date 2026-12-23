import { revalidatePath } from 'next/cache';
import { requireWorkspaceSession } from '../../../../workspaces/guard';
import { connectConfig, CONNECT_PATH } from '../../../../connector/config';
import { expandedPersonalClients, personalClients } from '../../../../connector/personal-config';
import { connectorAuth } from '../../../../connector/runtime';
import { LoopPage, PageHead, StateBlock } from '../../_loop-os/record';
import WorkspaceShell from '../../../../workspaces/WorkspaceShell';
export const dynamic='force-dynamic';
async function actor() {
  const session=await requireWorkspaceSession(CONNECT_PATH);
  const config=connectConfig();
  const direct=!!config?.allowedUsers.includes(session.userId)&&['OWNER','ADMIN'].includes(session.systemRole);
  const personal=session.systemRole==='OWNER'&&personalClients().some(c=>c.allowedUsers.includes(session.userId));
  const expanded=session.systemRole==='OWNER'&&expandedPersonalClients().some(c=>c.allowedUsers.includes(session.userId));
  return { session, enabled:direct||personal, approvalsEnabled:direct||expanded };
}
async function revoke(form:FormData) {
  'use server';
  const {session}=await actor();
  const id=form.get('id'); if(typeof id==='string') await connectorAuth.revoke({organizationId:session.organizationId,userId:session.userId},id);
  revalidatePath(CONNECT_PATH);
}
async function approve(form:FormData) {
  'use server';
  const {session,approvalsEnabled}=await actor(); const id=form.get('id');
  if(approvalsEnabled&&typeof id==='string') await connectorAuth.approve({organizationId:session.organizationId,userId:session.userId},id);
  revalidatePath(CONNECT_PATH);
}
export default async function Page(){
  const {session,enabled,approvalsEnabled}=await actor();
  const p={organizationId:session.organizationId,userId:session.userId};
  let grants:Awaited<ReturnType<typeof connectorAuth.list>>=[];
  let approvals:Awaited<ReturnType<typeof connectorAuth.listApprovals>>=[];
  let available=true;
  try{[grants,approvals]=await Promise.all([connectorAuth.list(p),connectorAuth.listApprovals(p)]);}catch{available=false;}
  return <WorkspaceShell session={session}><LoopPage><PageHead title="EMG Loop Connect" trail={[{label:'Connections',href:'/app/connections'},{label:'ChatGPT'}]} subtitle="Manage your own delegated ChatGPT connections and approvals."/>
    {!enabled?<StateBlock kind="denied" title="New connections disabled" body="Your account is not enabled for this integration. Existing grants can still be revoked if available."/>:null}
    {!available?<StateBlock kind="error" title="Connection records unavailable" body="Contact an administrator."/>:<>
      <h2>Connections</h2>{grants.length===0?<p>No connected ChatGPT grants.</p>:grants.map(g=><div key={g.id}><p>{g.clientId} — {g.revokedAt?'Revoked':g.expiresAt<=new Date()?'Expired':'Authorized'}</p>{!g.revokedAt&&<form action={revoke}><input type="hidden" name="id" value={g.id}/><button className="loop-btn">Revoke connection</button></form>}</div>)}
      <h2>Pending operations</h2>{approvals.length===0?<p>No pending approvals.</p>:approvals.map(a=><div key={a.id}><p>{a.operation}</p><pre>{a.summary}</pre><p>{a.approvedAt?'Approved; return to ChatGPT to execute.':'Review this exact change before approving.'}</p>{!a.approvedAt&&approvalsEnabled&&<form action={approve}><input type="hidden" name="id" value={a.id}/><button className="loop-btn loop-btn--primary">Approve this change</button></form>}</div>)}
    </>}
  </LoopPage></WorkspaceShell>;
}
