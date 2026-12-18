import {prisma} from "@emgloop/database";
import {timingSafeEqual} from "node:crypto";
import {collectPilotTelecom} from "../telecom-provider";
function authorized(req:Request){
 const key=process.env.LOOP_CENTER_TELECOM_CRON_SECRET||"";
 const a=Buffer.from(req.headers.get("authorization")||""),b=Buffer.from("Bearer "+key);
 return key.length>=32&&a.length===b.length&&timingSafeEqual(a,b);
}
export async function POST(req:Request){
 if(!authorized(req))return new Response(null,{status:403});
 const firm=process.env.LOOP_CENTER_VOICE_PILOT_FIRM||"",start=process.env.LOOP_CENTER_TELECOM_START_DAY||"";
 if(process.env.LOOP_CENTER_TELECOM_SYNC!=="enabled"||!firm||!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(start))return Response.json({enabled:false});
 try{
 const [target]=await prisma.$queryRaw<{day:string}[]>`
 SELECT d.day::date::text AS "day" FROM generate_series(GREATEST(${start}::date,(now() AT TIME ZONE 'UTC')::date-45),
    (now() AT TIME ZONE 'UTC')::date-1,interval '1 day') AS d(day)
 JOIN loop_center.firms f ON f.id=${firm} AND f.status='Active'
 LEFT JOIN loop_center.telecom_daily t ON t.firm=f.id AND t.day=d.day::date
 WHERE t.day IS NULL OR (d.day::date>=(now() AT TIME ZONE 'UTC')::date-4 AND t.fetched_at<now()-interval '6 hours')
 ORDER BY CASE WHEN t.day IS NULL THEN 0 ELSE 1 END,d.day LIMIT 1`;
 if(!target)return Response.json({updated:false});
 const snapshot=await collectPilotTelecom(firm,target.day.slice(0,7),target.day);
 await prisma.$executeRaw`INSERT INTO loop_center.telecom_daily(firm,day,data,fetched_at)
 VALUES(${firm},${target.day}::date,${JSON.stringify(snapshot)}::jsonb,${snapshot.fetchedAt}::timestamptz)
 ON CONFLICT(firm,day) DO UPDATE SET data=excluded.data,fetched_at=excluded.fetched_at
 WHERE telecom_daily.fetched_at<excluded.fetched_at`;
 return Response.json({updated:true,day:target.day,unresolved:snapshot.unresolved});
 }catch(e){
 // Never log provider credentials, phone numbers, file data or SQL parameters.
 const message=e instanceof Error?e.message:"";
 const category=/^Provider (Calls|Messages) HTTP [1-5][0-9]{2}$/.test(message)?message:"Telecom snapshot unavailable";
 console.warn("CONTACT_CENTER_TELECOM_SYNC",category);
 return new Response(null,{status:503});
 }
}
