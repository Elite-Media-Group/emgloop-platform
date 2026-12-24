import Link from 'next/link';
import {notFound} from 'next/navigation';
import {requirePermission} from '../../../../auth/guard';
import {hostedTeamsViewer} from '../../../../connector/hosted-teams-config';
import WorkspaceShell from '../../../../workspaces/WorkspaceShell';
import {LoopPage,PageHead} from '../../_loop-os/record';
export const dynamic='force-dynamic';

export default async function TeamsBrowserPage(){
 const session=await requirePermission('sourceConnections','view');
 const viewer=hostedTeamsViewer(session);
 if(!viewer)notFound();
 // The independent remote gateway enforces its own owner auth on the viewer and
 // every remote transport. No session credentials are passed into the frame.
 return <WorkspaceShell session={session}><LoopPage label="Teams browser">
   <PageHead trail={[{label:'Chats',href:'/app/chats'},{label:'Teams browser'}]} title="Microsoft Teams" subtitle="Your private hosted browser"/>
   <p>Sign in to your own Microsoft account inside the hosted browser if requested. Your Teams session may persist between visits. Loop does not read the browser or synchronize its messages.</p>
   <div style={{display:'flex',gap:12,flexWrap:'wrap',marginBlock:12}}>
     <Link className="loop-btn" href="/app/chats">Back to Chats</Link>
     <a className="loop-btn" href={viewer.viewerUrl} target="_blank" rel="noopener noreferrer">Open larger viewer</a>
   </div>
   <iframe title="Private Microsoft Teams remote browser" src={viewer.viewerUrl} sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer" allow="camera 'none'; microphone 'none'; clipboard-read 'none'; clipboard-write 'none'; geolocation 'none'" style={{display:'block',border:'1px solid var(--loop-border, #d1d5db)',borderRadius:8,width:'100%',height:'72vh',minHeight:420}}/>
 </LoopPage></WorkspaceShell>;
}
