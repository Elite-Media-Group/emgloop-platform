import "server-only";
import { returnKey } from "./document-return-policy";
export function pilotDocumentKey(firm:string){
  if(process.env.LOOP_CENTER_DOCUMENT_RETURN_PILOT!=="enabled"||
      !firm||firm!==process.env.LOOP_CENTER_VOICE_PILOT_FIRM) throw Error("Document return pilot disabled");
  return returnKey(process.env.LOOP_CENTER_DOCUMENT_RETURN_KEY);
}
export const privateHeaders={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
