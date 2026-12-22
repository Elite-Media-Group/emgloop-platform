import { prisma } from "@emgloop/database";
import { randomUUID } from "node:crypto";
import { identity, type DB } from "../server";
import { address } from "../message-policy";
import { ready } from "../message-carriers";
import { inventory } from "../source-lookup";
import { credentials, digestToken, sealDocument } from "../document-return-policy";
import { pilotDocumentKey, privateHeaders as headers } from "../document-return-server";
import { retrievePilotPhoto } from "../mms-photo";
import type { Item } from "../domain";

const reject=(message:string,status=403)=>Response.json({ok:false,message},{status,headers});
const validId=(x:unknown):x is string=>typeof x==="string"&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(x);
type Actor = NonNullable<Awaited<ReturnType<typeof identity>>>;
type Target={data:Item;provider_id:string;destination:string;approved:string|null};
async function target(db:DB,a:Actor,item:string,message:string,checklist:string,lock=false){
  if(lock){
    const [firm]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.firms WHERE id=${a.firm} AND status='Active' FOR UPDATE`;
    if(!firm)return null;
    // Keep firm-before-record locking consistent with secure-return routes.
    const [record]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.records WHERE firm=${a.firm} AND id=${item} FOR UPDATE`;
    if(!record)return null;
  }
  const [row]=await db.$queryRaw<Target[]>`
    SELECT r.data,m.provider_id,m.destination,p.sms approved
    FROM loop_center.records r
    JOIN loop_center.messages m ON m.firm=r.firm AND m.item=r.id
    JOIN loop_center.messaging_pilot p ON p.firm=r.firm
    JOIN loop_center.firms f ON f.id=r.firm AND f.status='Active'
    WHERE r.firm=${a.firm} AND r.id=${item} AND m.id=${message}::uuid
    AND m.channel='sms' AND m.direction='in' AND m.state='Received'
    AND (r.owner=${a.id} OR ${a.role==="Manager"})
    AND (r.data->>'archived') IS DISTINCT FROM 'true'
    AND (r.data->>'dnc') IS DISTINCT FROM 'true'`;
  if(!row||!row.data.owner||!row.data.documents?.some(x=>x.id===checklist&&!x.received)||
    address("sms",row.data.phone)!==row.destination||row.approved!==row.destination||
    !/^(SM|MM)[a-f\d]{32}$/i.test(row.provider_id||""))return null;
  return row;
}
export async function POST(req:Request){
  if(req.headers.get("x-loop-document")!=="1")return reject("Unauthorized");
  try{
    const a=await identity(prisma);
    if(!a||!["Agent","Manager"].includes(a.role)||!ready("sms",a.firm))return reject("Pilot access required");
    const key=pilotDocumentKey(a.firm);
    const p=await req.json();
    if(!p||p.synthetic!==true||typeof p.item!=="string"||!p.item||p.item.length>100||
       !validId(p.message)||typeof p.checklist!=="string"||!p.checklist||p.checklist.length>100)
      return reject("Select one harmless requested test document.",400);
    const first=await target(prisma,a,p.item,p.message,p.checklist);
    if(!first)return reject("Photo or checklist unavailable.");
    // The digest is namespaced separately from public return-link tokens.
    // One provider message can be imported at most once, including after rejection.
    const digest=digestToken("mms-import-v1:"+a.firm+":"+first.provider_id);
    const [known]=await prisma.$queryRaw<{id:string}[]>`SELECT id::text FROM loop_center.document_returns WHERE firm=${a.firm} AND digest=${digest}`;
    if(known)return reject("This photo was already imported. Check Documents.",409);
    const [pending]=await prisma.$queryRaw<{id:string}[]>`SELECT id::text FROM loop_center.document_returns
       WHERE firm=${a.firm} AND item=${p.item} AND checklist=${p.checklist} AND state IN ('Requested','Quarantined')`;
    if(pending)return reject("An upload request is already open for this document. Use another outstanding checklist item.",409);
    const env=process.env;
    let photo;
    try{
      photo=await retrievePilotPhoto({
        account:env.LOOP_CENTER_TWILIO_ACCOUNT_SID||"",username:env.LOOP_CENTER_TWILIO_KEY_SID||"",
        secret:env.LOOP_CENTER_TWILIO_KEY_SECRET||"",message:first.provider_id,
        from:first.destination,to:inventory(a.firm)[0]||""
      });
    }catch{return reject("Could not verify or retrieve a single JPEG/PNG under 2 MB. Use the secure upload link instead.",422);}
    return await prisma.$transaction(async db=>{
      const row=await target(db,a,p.item,p.message,p.checklist,true);
      const latest=await identity(db);
      if(!latest||latest.id!==a.id||latest.firm!==a.firm||latest.role!==a.role)return reject("Access changed.");
      if(!row||row.provider_id!==first.provider_id||row.destination!==first.destination)return reject("Contact or message changed.");
      const [count]=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM loop_center.document_returns
        WHERE firm=${a.firm} AND item=${p.item} AND created>=now()-interval '24 hours'`;
      if(!count||count.n>=10)return reject("Daily test document limit reached.",429);
      const id=randomUUID(),cipher=sealDocument(photo.bytes,key,a.firm,p.item,id),pin=credentials(key).pinMac;
      const n=await db.$executeRaw`INSERT INTO loop_center.document_returns(id,firm,item,folder,checklist,creator,digest,pin_mac,expires,state,file_name,ciphertext,uploaded)
        VALUES(${id}::uuid,${a.firm},${p.item},'General',${p.checklist},${a.id},${digest},${pin},now(),'Quarantined',${photo.name},${cipher},now())
        ON CONFLICT DO NOTHING`;
      if(!n)return reject("Already imported or another request is open. Check Documents.",409);
      await db.$executeRaw`INSERT INTO loop_center.events(firm,item,actor,kind,detail)
        VALUES(${a.firm},${p.item},${a.id},'Secure document uploaded',${JSON.stringify({request:id,state:"Quarantined",uploader:"mms",message:p.message})}::jsonb)`;
      return Response.json({ok:true,message:"Harmless test photo attached to the selected checklist item and quarantined. Manager scan and review required."},{headers});
    });
  }catch{return reject("MMS import unavailable. No attachment confirmed; check Documents before retrying.",503);}
}
