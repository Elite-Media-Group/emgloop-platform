import { POST as personalOperations } from '../operations/route';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 if(new URL(request.url).pathname!=='/api/connector/personal/communications')return new Response(null,{status:404});
 return personalOperations(request);
}
