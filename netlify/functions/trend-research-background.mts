import {timingSafeEqual} from 'node:crypto';

// The 202 acknowledges receipt, not research success. Authenticate before any work.
export default async(request:Request)=>{
 const secret=process.env.TREND_RESEARCH_CRON_SECRET;
 const expected=Buffer.from(secret??'');
 const supplied=Buffer.from(request.headers.get('authorization')??'');
 const valid=Buffer.from(`Bearer ${secret??''}`);
 if(request.method!=='POST'||!expected.length||supplied.length!==valid.length||!timingSafeEqual(supplied,valid))return;
 const started=Date.now();
 try {
  const response=await fetch('https://app.emgloop.com/api/trends/research',{method:'POST',headers:{authorization:`Bearer ${secret}`},signal:AbortSignal.timeout(55_000),redirect:'error'});
  if(!response.ok)throw Error('TREND_RESEARCH_SWEEP_UNAVAILABLE');
  const outcome=await response.json() as {status?:string;count?:number};
  const fields={elapsedMs:Date.now()-started,status:outcome.status,count:outcome.count};
  // A successful HTTP response can still report an incomplete/failed model pass.
  // Keep these distinguishable from genuinely successful cached research and budget limits.
  if(outcome.status?.startsWith('Research temporarily unavailable')||outcome.status==='Research returned incomplete topic coverage')
   console.warn('trend-research: retryable outcome',fields);
  else console.info('trend-research: completed',fields);
 }catch {
  console.error('trend-research: sweep failed',{elapsedMs:Date.now()-started});
  throw Error('TREND_RESEARCH_SWEEP_FAILED');
 }
};
export const config={background:true,method:'POST'};
