import {requireWorkspace} from '../../../../../workspaces/guard';
import Link from 'next/link';
import { prisma } from '@emgloop/database';
import { authorize,eastern } from './access';
import { validate } from './model';
import CostDesk from './desk';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams?:{month?:string}}){
  await requireWorkspace('ADMIN');
  const {organizationId:org}=await authorize();
  const today=eastern();
  const period=searchParams?.month && /^20\d\d-(0[1-9]|1[012])$/.test(searchParams.month)?searchParams.month:today.slice(0,7);
  const start=period+'-01';
  const [rows,ai,grid]=await Promise.all([
    prisma.$queryRaw<Array<{company:string;agent:string;revision:number;data:unknown}>>`
    SELECT DISTINCT ON(company,agent) company,agent,revision,data FROM loop_costs.seat_revision
    WHERE org=${org} AND period=${period} ORDER BY company,agent,revision DESC`,
    prisma.$queryRaw<Array<{task:string;n:number;priced:number;cost:string|null;tokens:string|null}>>`
    SELECT "taskId" task,count(*)::int n,count("costMicros")::int priced,
      (sum("costMicros")/1000000.0)::text cost,sum("inputTokens"+"outputTokens")::text tokens
    FROM ai_invocations WHERE "organizationId"=${org}
    AND "requestedAt">=(${start}::timestamp AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC'
    AND "requestedAt"<((${start}::timestamp+interval '1 month') AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC'
    GROUP BY 1 ORDER BY sum("costMicros") DESC NULLS LAST`,
    prisma.$queryRaw<Array<{n:number;cost:string|null;priced:number}>>`
    SELECT count(*)::int n,count("costCents")::int priced,(sum("costCents")/100.0)::text cost FROM marketplace_calls
    WHERE "organizationId"=${org} AND provider='callgrid' AND "campaignLabel" ILIKE '%ssdi%'
    AND "sourceOccurredAt">=(${start}::timestamp AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC'
    AND "sourceOccurredAt"<((${start}::timestamp+interval '1 month') AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC'`
  ]);
  const g=grid[0];
  return <main style={{maxWidth:1240,margin:'auto',padding:'24px 4%'}}>
    <Link href="/app/admin/marketplace">← CallGrid Intelligence</Link>
    <h1 className="loop-title">Contact center profitability</h1>
    <p>EMG administrators only · USD · Eastern time · Planning and internal reporting only</p>
    <form><input aria-label="Report month" type="month" name="month" defaultValue={period}/> <button>View month</button></form>
    <CostDesk key={period} period={period} today={today} records={rows.map(r=>({...r,data:validate(r.data)}))}/>
    <h2>Provider checks · {period}</h2>
    <p>SSDI in Loop · {g?.n} calls · {g?.priced} with cost fields · {g?.cost==null?'Unavailable':'$'+Number(g.cost).toFixed(2)} recorded. These fields can understate spend and are excluded from the seat ledger.</p>
    {period==='2026-12'&&<p role="alert"><strong>Reconciliation warning.</strong> December 1–16 snapshot at 5:34 PM ET on December 16. CallGrid reported $63.72 for 444 records and 129 connections. Loop recorded $0.20 at that time. Verify invoices before assigning costs.</p>}
    <details><summary>Organization AI usage by feature · all of Loop, excluded from seat totals</summary>
    <div style={{overflowX:'auto'}}><table cellPadding={8}><thead><tr><th>Task</th><th>Priced / total</th><th>Reported tokens</th><th>Known cost</th></tr></thead>
    <tbody>{ai.map(x=><tr key={x.task}><td>{x.task}</td><td>{x.priced} / {x.n}</td><td>{x.tokens??'Unknown'}</td><td>{x.cost===null?'Unknown':'$'+Number(x.cost).toFixed(4)}</td></tr>)}</tbody></table></div>
    {!ai.length&&<p>No AI usage recorded.</p>}</details>
  </main>;
}
