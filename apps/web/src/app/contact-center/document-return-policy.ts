import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
export const maxUpload=2097152;
export function returnKey(raw:string|undefined) {
  if(!raw||!/^([a-f\d]{64})$/i.test(raw)) throw Error("Document return encryption key is unavailable.");
  return Buffer.from(raw,"hex");
}
export const validToken=(token:string)=>/^[a-zA-Z0-9_-]{43}$/.test(token);
export const validPin=(pin:string)=>/^\d{8}$/.test(pin);
export const digestToken=(token:string)=>createHash("sha256").update(token).digest("hex");
const digestPin=(digest:string,pin:string,key:Buffer)=>createHmac("sha256",key).update("return-pin-v1:"+digest+":"+pin).digest("hex");
export function credentials(key:Buffer) {
  const token=randomBytes(32).toString("base64url");
  const pin=String(randomInt(100000000)).padStart(8,"0");
  const digest=digestToken(token);
  return {token,pin,digest,pinMac:digestPin(digest,pin,key)};
}
export function matchesPin(digest:string,pin:string,expected:string,key:Buffer){
  return validPin(pin)&&/^[a-f\d]{64}$/.test(expected)&&timingSafeEqual(Buffer.from(expected,"hex"),Buffer.from(digestPin(digest,pin,key),"hex"));
}
const aad=(firm:string,item:string,id:string)=>Buffer.from(JSON.stringify(["loop-center-document-return-v1",firm,item,id]));
export function sealDocument(bytes:Uint8Array,key:Buffer,firm:string,item:string,id:string){
  if(bytes.length<1||bytes.length>maxUpload)throw Error("Invalid file size");
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  cipher.setAAD(aad(firm,item,id));
  const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
}
export function unsealDocument(bytes:Uint8Array,key:Buffer,firm:string,item:string,id:string){
  if(bytes.length<29||bytes.length>maxUpload+28)throw Error("Invalid encrypted file");
  const raw=Buffer.from(bytes),decipher=createDecipheriv("aes-256-gcm",key,raw.subarray(0,12));
  decipher.setAAD(aad(firm,item,id));decipher.setAuthTag(raw.subarray(12,28));
  return Buffer.concat([decipher.update(raw.subarray(28)),decipher.final()]);
}
export async function boundedBytes(req:Pick<Request,"headers"|"body">){
  const claimed=req.headers.get("content-length");
  if(claimed!==null&&(!/^\d+$/.test(claimed)||Number(claimed)>maxUpload))throw Error("File too large");
  if(!req.body)throw Error("No file");
  const reader=req.body.getReader(),chunks:Uint8Array[]=[];
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>maxUpload){await reader.cancel();throw Error("File too large");}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  return Buffer.concat(chunks);
}

