import 'server-only';
import { prisma, repositories, type WorkPrincipal } from '@emgloop/database';
import { sourceConnections } from '../connections/source-connection-runtime';
import { loadNeedsYou } from '../daily-loop/needs-you';
import { loadChatsDigests } from '../daily-loop/chats';
import { projectTelegramFollowups } from './personal-communications-projection';

// The connector only reads the signed-in owner's own data. No provider credentials,
// raw messages, arbitrary chat IDs or delegated employee identities cross this boundary.
export async function readCommunications(p:WorkPrincipal, limit:number|null) {
 const status=await sourceConnections().status(p);
 if(!status.permitted)return null;
 const sources=status.providers.map(r=>({provider:r.profile.provider,configured:r.configured,state:r.state,
  lastObservedAt:r.lastObservedAt,contentAuthorized:r.contentAuthorized,
  // Teams has no personal-account ingestion adapter in this release.
  availableInPlugin:r.profile.provider==='TELEGRAM'&&r.state==='READY'&&r.contentAuthorized}));
 if(limit===null)return {sources,teams:{state:'COMPANION_REQUIRED',backgroundSyncVerified:false},source:'Loop connection status; not a live provider query'};
 const telegram=sources.find(x=>x.provider==='TELEGRAM');
 if(!telegram?.availableInPlugin)return {state:'NOT_AVAILABLE',reason:'Telegram must be ready with active content consent',source:telegram??null,items:[]};
 const now=new Date();
 const [digests,items]=await Promise.all([
  loadChatsDigests(p,now),
  loadNeedsYou(p,200,prisma,['NEEDS_YOU','WAITING_ON_THEM'],true)
 ]);
 // Fail closed on non-business, stale or unknown conversations. Keep generated
 // commitments separate from original messages. The business label is model-derived.
 const projection=projectTelegramFollowups(digests,items,now,limit);
 // Recheck consent and authorization after reading so a withdrawn connection is not released.
 const current=await sourceConnections().status(p);
 if(!current.permitted||!current.providers.some(r=>r.profile.provider==='TELEGRAM'&&r.state==='READY'&&r.contentAuthorized)
  ||!await repositories.iam.can({organizationId:p.organizationId,userId:p.userId,resource:'employeeIntelligence',action:'view'}))return null;
 return {state:'AVAILABLE',asOf:now,lastObservedAt:telegram.lastObservedAt,source:'Own Loop-derived business follow-ups, not raw messages; model interpretation, coverage may be incomplete',
  ...projection};
}
