import {prisma} from "@emgloop/database";
import {identity} from "../server";
import {allowedRecipient,configFor,reportingSources,rowsFor,previewThrough} from "../source-report-server";
import {columns,localDate,validDay,validateMilestone} from "../source-report-model";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(status=403)=>new Response(null,{status,headers});
export async function POST(req:Request){
 if(req.headers.get("x-loop-report")!=="1")return fail();
 try{
  // Preview, export, configuration and delivery remain locked to the approved EMG pilot.
  const a=await identity(prisma);if(!a||a.role!=="Manager"||process.env.LOOP_CENTER_SOURCE_REPORT_PILOT!=="enabled"||!process.env.LOOP_CENTER_VOICE_PILOT_FIRM||a.firm!==process.env.LOOP_CENTER_VOICE_PILOT_FIRM)return fail();
  const p=await req.json();
  if(!p||typeof p.op!=="string")return fail(400);
  if(p.op==="sources")return Response.json(await reportingSources(prisma,a.firm),{headers});
  if(typeof p.source!=="string"||p.source.length>100)return fail(400);
  return await prisma.$transaction(async db=>{
    const [f]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.firms WHERE id=${a.firm} AND status='Active' FOR UPDATE`;
    const latest=await identity(db);
    if(!f||latest?.id!==a.id||latest.firm!==a.firm||latest.role!=="Manager")return fail();
    const source=(await reportingSources(db,a.firm)).find(x=>x.id===p.source);if(!source)return fail();
    const config=await configFor(db,a.firm,source.id);
    if(p.op==="config")return Response.json(config||null,{headers});
    if(p.op==="save"){
      const cols=columns(p.cols),tz=String(p.timezone||""),time=String(p.time||""),start=String(p.start||""),recipient=String(p.recipient||"").trim().toLowerCase();
      if(tz.length>80||recipient.length>180||(recipient&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||!validDay(start))return fail(400);
      const now=localDate(new Date(),tz);
      if(start>now.day)return fail(400);
      const enabled=p.enabled===true;
      if(enabled&&!(await allowedRecipient(db,a.firm,recipient)))return fail(403);
      if(config&&config.revision!==p.revision)return fail(409);
      if(!config&&p.revision!==0)return fail(409);
      const n=await db.$executeRaw`INSERT INTO loop_center.source_report_configs(firm,source,cols,start_day,send_time,timezone,recipient,enabled,created_day)
        VALUES(${a.firm},${source.id},${JSON.stringify(cols)}::jsonb,${start}::date,${time},${tz},${recipient},${enabled},${now.day}::date)
        ON CONFLICT(firm,source) DO UPDATE SET cols=excluded.cols,start_day=excluded.start_day,send_time=excluded.send_time,timezone=excluded.timezone,recipient=excluded.recipient,
         enabled=excluded.enabled,revision=source_report_configs.revision+1,updated=now() WHERE source_report_configs.revision=${p.revision}`;
      if(!n)return fail(409);
      await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,detail) VALUES(${a.firm},${a.id},'Source report configured',${JSON.stringify({source:source.id,enabled})}::jsonb)`;
      return Response.json(await configFor(db,a.firm,source.id),{headers});
    }
    if(!config)return fail(409);
    if(p.op==="milestone"){
      if(!/^\d{1,20}$/.test(String(p.intake)))return fail(400);
      // Confirm the exact canonical verified referral and source. Never
      // allow a manager to submit a guessed other-source event ID.
      const [r]=await db.$queryRaw<{id:string;arrival:string}[]>`SELECT e.id::text id,e.detail->>'arrivalAt' arrival FROM loop_center.events e
        WHERE e.firm=${a.firm} AND e.id::text=${String(p.intake)} AND e.kind='Call logged' AND e.detail->'attribution'->>'sourceId'=${source.id}
        AND e.detail->>'verifiedReferral' ~ '^CA[0-9a-fA-F]{32}$' AND NOT EXISTS(SELECT 1 FROM loop_center.events x WHERE x.firm=e.firm AND x.kind='Call logged' AND x.id<e.id AND x.detail->>'verifiedReferral'=e.detail->>'verifiedReferral' AND x.detail->'attribution'->>'sourceId'=${source.id})`;
      if(!r)return fail();
      const first=localDate(new Date(r.arrival),config.timezone).day,today=localDate(new Date(),config.timezone).day;
      const m=validateMilestone(p.field,p.value,first,today);
      await db.$executeRaw`INSERT INTO loop_center.source_report_milestones(firm,intake,field,value,actor)
       VALUES(${a.firm},${r.id}::bigint,${m.field},${m.value},${a.id})`;
      return Response.json({ok:true},{headers});
    }
    if(p.op==="preview"){
      const result=await rowsFor(db,config,previewThrough(config));
      return Response.json({rows:result.rows,cols:result.cols,through:previewThrough(config)},{headers});
    }
    if(p.op==="latest"){
      const result=await rowsFor(db,config,previewThrough(config));
      return new Response(result.csv,{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="source-report.csv"'}});
    }
    if(p.op==="history"){
      const records=await db.$queryRaw<{id:string;day:string;count:number;state:string}[]>`SELECT id::text,local_day::text AS "day",row_count AS "count",state FROM loop_center.source_report_runs
       WHERE firm=${a.firm} AND source=${source.id} AND config_revision=${config.revision} ORDER BY local_day DESC LIMIT 30`;
      return Response.json(records,{headers});
    }
    if(p.op==="download"){
      if(typeof p.id!=="string")return fail(400);
      const [r]=await db.$queryRaw<{report_csv:string}[]>`SELECT report_csv FROM loop_center.source_report_runs
       WHERE firm=${a.firm} AND source=${source.id} AND id::text=${p.id} AND config_revision=${config.revision} AND state='Sent'`;
      if(!r)return fail();
      await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,detail) VALUES(${a.firm},${a.id},'Source report downloaded',${JSON.stringify({source:source.id,run:p.id})}::jsonb)`;
      return new Response(r.report_csv,{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="scheduled-source-report.csv"'}});
    }
    return fail(400);
  },{timeout:15000});
 }catch{return fail(503);}
}
