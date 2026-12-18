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
