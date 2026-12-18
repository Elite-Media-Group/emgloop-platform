import {prisma} from "@emgloop/database";
import {randomUUID,timingSafeEqual} from "node:crypto";
import {allowedRecipient, configFor, reportingSources, rowsFor, type ReportConfig} from "../source-report-server";
import {scheduleDue} from "../source-report-model";
function authorized(req:Request){
 const secret=process.env.LOOP_CENTER_REPORT_CRON_SECRET||"",provided=req.headers.get("authorization")||"";
 const want="Bearer "+secret;
 const a=Buffer.from(provided),b=Buffer.from(want);
 return secret.length>=32&&a.length===b.length&&timingSafeEqual(a,b);
}
type Job={id:string;recipient:string;mail_subject:string;mail_body:string};
export async function POST(req:Request){
 if(!authorized(req))return new Response(null,{status:403});
 const firm=process.env.LOOP_CENTER_VOICE_PILOT_FIRM;
 if(process.env.LOOP_CENTER_SOURCE_REPORT_PILOT!=="enabled"||!firm||!process.env.RESEND_API_KEY||!process.env.LOOP_EMAIL_FROM)return Response.json({enabled:false});
 const due=await prisma.$queryRaw<ReportConfig[]>`SELECT firm,source,cols,start_day::text,send_time,timezone,recipient,enabled,revision,created_day::text
 FROM loop_center.source_report_configs WHERE firm=${firm} AND enabled ORDER BY source LIMIT 20`;
 let sent=0,review=0;
 for(const candidate of due){
  try{
   const time=scheduleDue(new Date(),candidate.timezone,candidate.send_time,candidate.created_day);
   if(!time)continue;
   // Freeze the exact cumulative CSV before attempting delivery; unique
   // firm/source/local day and provider idempotency protect retries.
   const job=await prisma.$transaction(async db=>{
     const [f]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.firms WHERE id=${firm} AND status='Active' FOR UPDATE`;
     if(!f)return null;
     const config=await configFor(db,firm,candidate.source);
     if(!config?.enabled||config.revision!==candidate.revision||!(await allowedRecipient(db,firm,config.recipient))||
       !(await reportingSources(db,firm)).some(s=>s.id===config.source))return null;
     const [existing]=await db.$queryRaw<{id:string;state:string;config_revision:number}[]>`SELECT id::text,state,config_revision FROM loop_center.source_report_runs WHERE firm=${firm} AND source=${config.source} AND local_day=${time.day}::date FOR UPDATE`;
     if(existing&&existing.config_revision!==config.revision){
       await db.$executeRaw`UPDATE loop_center.source_report_runs SET state='Review' WHERE id::text=${existing.id} AND state<>'Sent'`;return null;
     }
     if(!existing){
       const report=await rowsFor(db,config,time.through);
       const subject="EMG Loop — internal source report";
       const body="Your fictional pilot source report through "+time.through+" is ready. Sign in to EMG Loop and choose Source reports to view or download it. No customer information is included in this email.\n\nhttps://contact.emgloop.com/contact-center/client#source-reports";
       await db.$executeRaw`INSERT INTO loop_center.source_report_runs(id,firm,source,local_day,config_revision,report_csv,row_count,recipient,mail_subject,mail_body)
          VALUES(${randomUUID()}::uuid,${firm},${config.source},${time.day}::date,${config.revision},${report.csv},${report.rows.length},${config.recipient},${subject},${body}) ON CONFLICT DO NOTHING`;
     }
     const [claimed]=await db.$queryRaw<Job[]>`UPDATE loop_center.source_report_runs
     SET state='Sending',attempts=attempts+1,attempted=now() WHERE firm=${firm} AND source=${config.source} AND local_day=${time.day}::date
     AND config_revision=${config.revision} AND recipient=${config.recipient} AND attempts<5 AND created>now()-interval '12 hours'
     AND (state='Pending' OR (state='Sending' AND attempted<now()-interval '5 minutes'))
     RETURNING id::text,recipient,mail_subject,mail_body`;
     return claimed||null;
   },{timeout:15000});
   if(!job)continue;
   // Recheck the exact config and recipient immediately before network send.
   const config=await configFor(prisma,firm,candidate.source);
   if(!config?.enabled||config.revision!==candidate.revision||config.recipient!==job.recipient||!(await allowedRecipient(prisma,firm,job.recipient))){
      await prisma.$executeRaw`UPDATE loop_center.source_report_runs SET state='Review' WHERE id::text=${job.id}`;review++;continue;
   }
   try{
    const res=await fetch("https://api.resend.com/emails",{method:"POST",headers:{
     "Authorization":"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"loop-source-report/"+job.id
    },body:JSON.stringify({from:process.env.LOOP_EMAIL_FROM,to:[job.recipient],subject:job.mail_subject,text:job.mail_body}),redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw Error("provider rejected");
    const data=await res.json();if(typeof data.id!=="string")throw Error("provider response incomplete");
    await prisma.$executeRaw`UPDATE loop_center.source_report_runs SET state='Sent',provider_id=${data.id} WHERE id::text=${job.id} AND state='Sending'`;sent++;
   }catch{
    // Keep retries within Resend's idempotency window. Never send a different
    // payload or retry beyond the 12h / five-attempt threshold.
    await prisma.$executeRaw`UPDATE loop_center.source_report_runs SET state=CASE WHEN attempts>=5 OR created<=now()-interval '12 hours' THEN 'Review' ELSE 'Pending' END WHERE id::text=${job.id} AND state='Sending'`;
   }
  }catch{review++;}
 }
 return Response.json({sent,review});
}
