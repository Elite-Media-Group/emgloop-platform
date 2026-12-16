import { googleSearchConsole, googleSearchConsoleEnvironment } from '../../../../../google-search-console/google-search-console-runtime';
import { isWebPropertyKey } from '@emgloop/shared';
import Link from 'next/link';
import { repositories } from '@emgloop/database';
import { requireWorkspacePermission } from '../../../../../workspaces/guard';
import { requirePermission } from '../../../../../auth/guard';
import { loadOrFallback } from '../../../../../demo/db-health';

export const dynamic = 'force-dynamic';
const dollars = (n: number) => (n / 100).toLocaleString('en-US', {style:'currency',currency:'USD'});
const eastern = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
export default async function AttributionPage({searchParams}: {searchParams?: {site?:string}}) {
  const session = await requireWorkspacePermission('ADMIN','intelligence','view');
  await requirePermission('analytics','view');
  const end = new Date();
  const result = await loadOrFallback(() => repositories.websiteAnalytics.getCallAttribution(
    session.organizationId, new Date(end.getTime()-30*86400000), end));
  if (!result.ok || !result.data) return <main className="adm">Attribution unavailable. Try again shortly.</main>;
  const rows = result.data.slice(0,5000);
  const groups = new Map<string,{label:string; clicks:number; calls:number; billable:number; revenue:number; unknown:boolean; unknownBilling:boolean}>();
  for (const r of rows) {
    const label = [r.route,r.site || 'No site match',r.landing || 'Unknown entry'].join(' · ');
    const group = groups.get(label) ?? {label, clicks:0,calls:0,billable:0,revenue:0,unknown:false,unknownBilling:false};
    if (r.clicked) group.clicks++;
    if (r.called) group.calls++;
    if (r.billable) group.billable++;
    if (r.called && r.billable == null) group.unknownBilling = true;
    if (r.called && r.cents == null) group.unknown = true;
    if (r.cents != null) group.revenue += r.cents;
    groups.set(label,group);
  }
  const likely = rows.filter(r=>r.status==='Likely');
  const calls = rows.filter(r=>r.called);
  const sites = Array.from(new Set(['consumersupporthelp','careinmycity', ...rows.map(r=>r.site).filter((x):x is string=>!!x && isWebPropertyKey(x))]));
  const site = searchParams?.site;
  const env = googleSearchConsoleEnvironment();
  const report = site && sites.includes(site) && env.state==='CONFIGURED'
    ? await loadOrFallback(()=>googleSearchConsole(env).evidence({organizationId:session.organizationId,userId:session.userId},site))
    : null;
  const evidence = report?.ok && report.data?.ok ? report.data.evidence : null;
  const amounts = likely.flatMap(r=>r.cents==null?[]:[r.cents]);
  return <main className="adm" style={{padding:24}}>
    <Link href="/app/admin/marketplace">← CallGrid Intelligence</Link>
    <h1 className="loop-title">Website call attribution</h1>
    <p>Last 30 days · Eastern time · Internal EMG tracking numbers · Updated on page load</p>
    {result.data.length>5000 && <strong>Partial totals. Showing the latest 5,000 records.</strong>}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(155px,1fr))',gap:12}}>
      {Object.entries({'Phone clicks':rows.filter(r=>r.clicked).length,'Call records':calls.length,
        'Likely matches':likely.length,'Ambiguous calls':calls.filter(r=>r.status==='Ambiguous').length,
        'Unmatched calls':calls.filter(r=>r.status==='Unmatched').length,
        'Likely revenue':!likely.length?'No matches':amounts.length!==likely.length?'Incomplete':dollars(amounts.reduce((a,b)=>a+b,0))}).map(([k,v])=>
        <div key={k} style={{border:'1px solid #8999aa55',borderRadius:12,padding:16}}>{k}<br/><strong style={{fontSize:24}}>{v}</strong></div>)}
    </div>
    <p>Likely means one click and one call on the same tracking number within 120 seconds, in that order. Shared numbers cannot prove identity. Competing clicks and calls stay separate. Late data may change results. Revenue reflects reported cents, with missing amounts excluded. Use CallGrid for billing.</p>
    <h2>Entry pages and revenue</h2>
    {!rows.length && <p>No eligible calls or phone clicks in this period.</p>}
    <div style={{overflowX:'auto'}}><table cellPadding={9} style={{width:'100%',textAlign:'left'}}>
      <thead><tr><th>Vertical · Site · Entry page</th><th>Clicks</th><th>Calls</th><th>Billable</th><th>Revenue</th></tr></thead>
      <tbody>{Array.from(groups.values()).sort((a,b)=>b.revenue-a.revenue || b.calls-a.calls).map(g=>
        <tr key={g.label}><td>{g.label}</td><td>{g.clicks}</td><td>{g.calls}</td><td>{g.unknownBilling?'Incomplete':g.billable}</td><td>{!g.calls?'—':g.unknown?'Incomplete':dollars(g.revenue)}</td></tr>)}</tbody>
    </table></div>
    <h2>Google Search context</h2>
    <form method="get"><select name="site" aria-label="Website" defaultValue={site || 'consumersupporthelp'}>
      {sites.map(x=><option key={x} value={x}>{x}</option>)}
    </select> <button type="submit">Read Search Console</button></form>
    <p>Site-wide queries and pages are separate aggregates. They cannot identify a caller’s search. Limited to the rows Google returns and Loop can safely display.</p>
    {site && !evidence && <p>Search data unavailable. Check site binding and integrations access.</p>}
    {evidence && <>
      <details open><summary>Pages · {site}</summary>
        {evidence.pages ? <><p>{evidence.pages.startDate} – {evidence.pages.endDate} · {evidence.pages.rows.length} rows</p>
        {evidence.pages.rows.map((x,i)=><div key={i}>{x.page} · {x.clicks} clicks · {x.impressions} impressions</div>)}</> : 'Page data unavailable'}
      </details>
      <details><summary>Queries · {site}</summary>
        {evidence.queries ? <><p>{evidence.queries.startDate} – {evidence.queries.endDate} · {evidence.queries.rows.length} rows</p>
        {evidence.queries.rows.map((x,i)=><div key={i}>{x.query} · {x.clicks} clicks · {x.impressions} impressions</div>)}</> : 'Query data unavailable'}
      </details>
    </>}
    <h2>Call and click history</h2>
    <p>Expand a row for the observed path, referral and campaign ID. Times show the call when matched. Page locations describe content, not caller location.</p>
    {rows.map((r,i)=><details key={i} style={{padding:'12px 0',borderBottom:'1px solid #8999aa55',overflowWrap:'anywhere'}}>
      <summary style={{cursor:'pointer'}}>{[eastern.format(r.t),r.route,r.status,r.site,r.page,r.called && r.cents!=null ? dollars(r.cents):null].filter(Boolean).join(' · ')}</summary>
      {r.clicked && <><p>Entry {r.landing || 'unknown'} · Click {r.page || 'unknown'} · {r.device || 'Unknown device'} · {r.seconds == null ? 'Unknown duration' : r.seconds+'s to click'}</p>
        <p>Source {r.acquisition || 'unknown'} · Medium {r.medium || 'unknown'} · Campaign ID {r.tag || 'unknown'}</p>
        <p>{r.pages || 'No preceding page views recorded'}</p></>}
      {r.called && <p>{r.billable===null?'Billing unknown':r.billable?'Billable':'Nonbillable'}</p>}
    </details>)}
  </main>;
}
