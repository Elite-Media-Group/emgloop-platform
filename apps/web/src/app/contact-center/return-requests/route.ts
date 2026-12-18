import { prisma } from "@emgloop/database";
import { randomUUID } from "node:crypto";
import { identity } from "../server";
import { credentials, unsealDocument } from "../document-return-policy";
import { pilotDocumentKey, privateHeaders as headers } from "../document-return-server";
import type { Item } from "../domain";
const fail=(status=403)=>new Response(null,{status,headers});
type ReturnRow={id:string;folder:string;checklist:string;state:string;name:string|null;expires:string;created:string;uploaded:string|null};
export async function POST(req:Request){
  if(req.headers.get("x-loop-document")!=="1")return fail();
  try{
    const a=await identity(prisma);
    if(!a||!["Manager","Agent"].includes(a.role))return fail();
    const key=pilotDocumentKey(a.firm);
    const p=await req.json();
    if(!p||typeof p.item!=="string"||p.item.length>100||
      !["list","create","revoke","review","download"].includes(p.op))return fail(400);
    return await prisma.$transaction(async db=>{
      // Match the existing firm-before-record mutation lock ordering.
      const [firm]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.firms WHERE id=${a.firm} AND status='Active' FOR UPDATE`;
      if(!firm)return fail();
      const latest=await identity(db);
      if(latest?.id!==a.id||latest.firm!==a.firm||latest.role!==a.role)return fail();
      const [record]=await db.$queryRaw<{data:Item;revision:number}[]>`
        SELECT data,revision FROM loop_center.records WHERE firm=${a.firm} AND id=${p.item}
        AND (owner IS NULL OR owner=${a.id} OR ${a.role==="Manager"})
        AND (data->>'archived') IS DISTINCT FROM 'true' FOR UPDATE`;
      if(!record)return fail();
      const list=()=>db.$queryRaw<ReturnRow[]>`
        SELECT id::text,folder,checklist,CASE WHEN state='Requested' AND expires<=now() THEN 'Expired' ELSE state END state,
        file_name name,expires::text,created::text,uploaded::text
        FROM loop_center.document_returns WHERE firm=${a.firm} AND item=${p.item} ORDER BY created DESC LIMIT 100`;
      if(p.op==="list")return Response.json(await list(),{headers});
      if(p.op==="create"){
        if(record.data.dnc||p.synthetic!==true||typeof p.folder!=="string"||typeof p.checklist!=="string"||
          !record.data.documents?.some(x=>x.id===p.checklist&&!x.received))return fail(400);
        if(p.folder!=="General"){
          const [event]=await db.$queryRaw<{id:string}[]>`SELECT id::text FROM loop_center.events WHERE firm=${a.firm} AND item=${p.item}
          AND id::text=${p.folder} AND (kind='Intake saved' OR (kind='Call logged' AND detail ? 'intake'))`;
          if(!event)return fail(400);
        }
        await db.$executeRaw`UPDATE loop_center.document_returns SET state='Revoked' WHERE firm=${a.firm} AND item=${p.item} AND state='Requested' AND expires<=now()`;
        const [count]=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM loop_center.document_returns WHERE firm=${a.firm} AND item=${p.item} AND created>=now()-interval '24 hours'`;
        if(!count||count.n>=10)return fail(429);
        const id=randomUUID(),c=credentials(key);
        const n=await db.$executeRaw`INSERT INTO loop_center.document_returns(id,firm,item,folder,checklist,creator,digest,pin_mac,expires)
          VALUES(${id}::uuid,${a.firm},${p.item},${p.folder},${p.checklist},${a.id},${c.digest},${c.pinMac},now()+interval '24 hours') ON CONFLICT DO NOTHING`;
        if(!n)return fail(409);
        await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,item,kind,detail) VALUES(${a.firm},${a.id},${p.item},'Secure document requested',${JSON.stringify({request:id})}::jsonb)`;
        return Response.json({token:c.token,pin:c.pin,rows:await list()},{headers});
      }
      if(typeof p.id!=="string"||! /^[a-f\d-]{36}$/i.test(p.id))return fail(400);
      const [row]=await db.$queryRaw<{id:string;state:string;folder:string;checklist:string;file_name:string|null;ciphertext:Uint8Array|null;creator:string}[]>`
        SELECT id::text,state,folder,checklist,file_name,ciphertext,creator FROM loop_center.document_returns
        WHERE firm=${a.firm} AND item=${p.item} AND id::text=${p.id} FOR UPDATE`;
      if(!row)return fail();
      if(p.op==="download"){
        // Accept/review requires a manager. Quarantined files cannot be
        // opened in the browser; authorized managers can retrieve the
        // synthetic test file for independent offline scanning.
        if((row.state!=="Received"&&(a.role!=="Manager"||row.state!=="Quarantined"))||
          !row.ciphertext||!row.file_name)return fail();
        const bytes=unsealDocument(row.ciphertext,key,a.firm,p.item,row.id);
        await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,item,kind,detail) VALUES(${a.firm},${a.id},${p.item},'Returned file downloaded',${JSON.stringify({request:row.id})}::jsonb)`;
        return new Response(new Uint8Array(bytes),{headers:{...headers,"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="'+row.file_name+'"'}});
      }
      let next:string;
      if(p.op==="revoke"&&row.state==="Requested"&&(a.role==="Manager"||row.creator===a.id))next="Revoked";
      else if(p.op==="review"&&a.role==="Manager"&&row.state==="Quarantined"&&p.reviewed===true&&["Received","Rejected"].includes(p.decision)){
        next=p.decision;
        if(next==="Received"){
          const doc=record.data.documents?.find(x=>x.id===row.checklist);
          if(!doc||record.data.dnc||record.data.revision!==record.revision)return fail(409);
          doc.received=true;record.data.revision++;record.data.updated=new Date().toISOString();
          const n=await db.$executeRaw`UPDATE loop_center.records SET data=${JSON.stringify(record.data)}::jsonb,revision=revision+1,updated=now()
            WHERE firm=${a.firm} AND id=${p.item} AND revision=${record.revision}`;
          if(!n)return fail(409);
        }
      }else return fail();
      await db.$executeRaw`UPDATE loop_center.document_returns SET state=${next},reviewed=now() WHERE id::text=${row.id} AND firm=${a.firm} AND item=${p.item}`;
      await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,item,kind,detail) VALUES(${a.firm},${a.id},${p.item},${"Secure document "+next.toLowerCase()},${JSON.stringify({request:row.id})}::jsonb)`;
      return Response.json(await list(),{headers});
    });
  }catch{return fail(503);}
}
