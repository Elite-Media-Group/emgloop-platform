// Keep the short scheduled invocation independent of model latency.
export default async()=>{
 const secret=process.env.TREND_RESEARCH_CRON_SECRET;
 if(!secret)throw Error('TREND_RESEARCH_SECRET_MISSING');
 const response=await fetch('https://app.emgloop.com/.netlify/functions/trend-research-background',{method:'POST',headers:{authorization:`Bearer ${secret}`},signal:AbortSignal.timeout(15_000),redirect:'error'});
 if(response.status!==202)throw Error('TREND_RESEARCH_QUEUE_UNAVAILABLE');
 console.info('trend-research: queued');
};
export const config={schedule:'*/10 * * * *'};
