import "server-only";
import type {DB} from "./server";
import {columns,makeRows,csv,localDate,prevDay, type Column,type Milestone,type Referral} from "./source-report-model";
import type {Directory} from "./sources";
export type ReportConfig={firm:string;source:string;cols:Column[];start_day:string;send_time:string;timezone:string;recipient:string;enabled:boolean;revision:number;created_day:string};
export async function reportingSources(db:DB,firm:string){
 const [f]=await db.$queryRaw<{book:Directory|null}[]>`SELECT settings->'directory' book FROM loop_center.firms WHERE id=${firm} AND status='Active'`;
 return f?.book?.sources||[];
}
export async function configFor(db:DB,firm:string,source:string){
 const [row]=await db.$queryRaw<ReportConfig[]>`SELECT firm,source,cols,start_day::text,send_time,timezone,recipient,enabled,revision,created_day::text FROM loop_center.source_report_configs WHERE firm=${firm} AND source=${source}`;
 return row;
}
export async function rowsFor(db:DB,c:ReportConfig,through:string){
 // Only source IDs resolved from the verified provider parent leg at arrival.
 // Older events without a provider parent have no proven distinct intake identity.
 const referrals=await db.$queryRaw<Referral[]>`
   SELECT DISTINCT ON(e.detail->>'verifiedReferral')
    e.id::text AS id,e.detail->'attribution'->>'sourceId' AS "sourceId",
    e.detail->'attribution'->>'firm_code' AS "firmCode",e.detail->'attribution'->>'campaign' AS campaign,
    e.detail->>'arrivalAt' AS arrival,e.logged::text AS logged,e.detail->>'outcome' AS outcome,
    e.detail->>'intakeComplete'='true' AS complete
   FROM loop_center.events e
   WHERE e.firm=${c.firm} AND e.kind='Call logged' AND e.detail->'attribution'->>'sourceId'=${c.source}
    AND e.detail->>'verifiedReferral' ~ '^CA[0-9a-fA-F]{32}$'
    AND e.detail->>'arrivalAt' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T'
    AND ((e.detail->>'arrivalAt')::timestamptz AT TIME ZONE ${c.timezone})::date BETWEEN ${c.start_day}::date AND ${through}::date
   ORDER BY e.detail->>'verifiedReferral',e.id LIMIT 10001`;
 if(referrals.length>10000)throw Error("Report too large; narrow the start date");
 const ids=referrals.map(r=>r.id);
 const milestone=ids.length?await db.$queryRaw<Milestone[]>`
   SELECT intake::text,field,value FROM loop_center.source_report_milestones WHERE firm=${c.firm} AND intake::text=ANY(${ids}::text[]) ORDER BY id`:[];
 const rows=makeRows(referrals,milestone,c.source,c.start_day,through,c.timezone);
 const columnsSafe=columns(c.cols);
 return {rows,cols:columnsSafe,csv:csv(columnsSafe,rows)};
}
export async function allowedRecipient(db:DB,firm:string,recipient:string){
 if(process.env.LOOP_CENTER_SOURCE_REPORT_PILOT!=="enabled"||firm!==process.env.LOOP_CENTER_VOICE_PILOT_FIRM||!recipient)return false;
 const [p]=await db.$queryRaw<{email:string|null}[]>`SELECT email FROM loop_center.messaging_pilot WHERE firm=${firm}`;
 // This is the existing independently tested EMG email destination, never a
 // new customer/source mailbox. An active manager with that exact email must
 // be able to authenticate to retrieve the report.
 const [m]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.members WHERE firm=${firm} AND active AND secret IS NOT NULL AND role='Manager' AND lower(email)=lower(${recipient})`;
 return !!m&&p?.email?.toLowerCase()===recipient.toLowerCase();
}
export function previewThrough(c:ReportConfig,now=new Date()){return prevDay(localDate(now,c.timezone).day);}
