import { prisma } from "@emgloop/database";
import { boundedBytes,digestToken,matchesPin,sealDocument,validToken } from "../../document-return-policy";
import { pilotDocumentKey,privateHeaders as headers } from "../../document-return-server";
import { validDocument } from "../../file-policy";
const fail=(status=400)=>new Response("Upload unavailable. Ask the agent for a new link.",{status,headers});
export async function POST(req:Request){
  try{
    const token=req.headers.get("x-return-token")||"",pin=req.headers.get("x-return-code")||"";
    if(!validToken(token)||pin.length>16||req.headers.get("x-return-synthetic")!=="1")return fail();
    const firm=process.env.LOOP_CENTER_VOICE_PILOT_FIRM||"",key=pilotDocumentKey(firm);
    const name=decodeURIComponent(req.headers.get("x-file-name")||"");
    const bytes=await boundedBytes(req);
    if(!validDocument(name,bytes))return fail();
    const digest=digestToken(token);
    return await prisma.$transaction(async db=>{
      // Lock firm then record then request, as authenticated mutations do.
      const [f]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.firms WHERE id=${firm} AND status='Active' FOR UPDATE`;
      if(!f)return fail();
      const [lookup]=await db.$queryRaw<{item:string}[]>`SELECT item FROM loop_center.document_returns WHERE firm=${firm} AND digest=${digest}`;
      if(!lookup)return fail();
      const [record]=await db.$queryRaw<{id:string}[]>`SELECT id FROM loop_center.records WHERE firm=${firm} AND id=${lookup.item}
        AND (data->>'archived') IS DISTINCT FROM 'true' AND (data->>'dnc') IS DISTINCT FROM 'true' FOR UPDATE`;
      if(!record)return fail();
      const [row]=await db.$queryRaw<{id:string;pin_mac:string;attempts:number;creator:string}[]>`
        SELECT id::text,pin_mac,attempts,creator FROM loop_center.document_returns WHERE firm=${firm} AND item=${lookup.item}
        AND digest=${digest} AND state='Requested' AND expires>now() FOR UPDATE`;
      if(!row||row.attempts>=5)return fail();
      if(!matchesPin(digest,pin,row.pin_mac,key)){
        await db.$executeRaw`UPDATE loop_center.document_returns SET attempts=attempts+1,state=CASE WHEN attempts+1>=5 THEN 'Revoked' ELSE state END WHERE id::text=${row.id}`;
        return fail();
      }
      const cipher=sealDocument(bytes,key,firm,lookup.item,row.id);
      const n=await db.$executeRaw`UPDATE loop_center.document_returns SET state='Quarantined',uploaded=now(),file_name=${name},ciphertext=${cipher}
        WHERE firm=${firm} AND item=${lookup.item} AND id::text=${row.id} AND state='Requested'`;
      if(!n)return fail();
      await db.$executeRaw`INSERT INTO loop_center.events(firm,item,actor,kind,detail) VALUES(${firm},${lookup.item},${row.creator},'Secure document uploaded',${JSON.stringify({request:row.id,state:"Quarantined",uploader:"link"})}::jsonb)`;
      return Response.json({received:true},{headers});
    });
  }catch{return fail(503);}
}
