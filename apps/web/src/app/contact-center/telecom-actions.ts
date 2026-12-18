"use server";
import { prisma } from "@emgloop/database";
import { staff } from "./server";
import { collectPilotTelecom } from "./telecom-provider";
export async function previewTelecom(firm:string,month:string) {
  try {
    const s=await staff(true);
    const [record]=await prisma.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.firms WHERE id=${firm} AND org=${s.organizationId} AND status='Active'`;
    if(!record) return {error:"Workspace unavailable."};
    const data=await collectPilotTelecom(record.id,month);
    return {data};
  }catch{
    return {error:"Unable to retrieve a complete pilot provider snapshot. No verified amounts changed."};
  }
}

export async function scheduledTelecom(firm:string,month:string){
 try {
  const s=await staff(false);
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))return null;
  const [result]=await prisma.$queryRaw<{days:number;since:string;through:string;cost:number;calls:number;messages:number;seconds:number;unresolved:number;fetchedAt:string}[]>`
    SELECT count(*)::int days,min(t.day)::text since,max(t.day)::text through,
      coalesce(sum((t.data->>'carrierCost')::numeric),0)::float8 cost,
      coalesce(sum((t.data->>'calls')::int),0)::int calls,
      coalesce(sum((t.data->>'messages')::int),0)::int messages,
      coalesce(sum((t.data->>'seconds')::int),0)::int seconds,
      coalesce(sum((t.data->>'unresolved')::int),0)::int unresolved,
      max(t.fetched_at)::text "fetchedAt"
    FROM loop_center.telecom_daily t JOIN loop_center.firms f ON f.id=t.firm
    WHERE f.org=${s.organizationId} AND f.id=${firm} AND to_char(t.day,'YYYY-MM')=${month}`;
  if(!result?.days)return null;
  return result;
 }catch{return null;}
}
