import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {TREND_SWEEP_BUDGET_MS,trendSweepSignal} from '../src/trends/research-deadline';
import schedule from '../../../netlify/functions/trend-research-sync.mjs';
import background from '../../../netlify/functions/trend-research-background.mjs';

test('cron queues, background rejects unauthorized calls and handles accepted sweeps',async()=>{
 const prior=process.env.TREND_RESEARCH_CRON_SECRET;
 const originalFetch=globalThis.fetch;
 const calls:string[]=[];
 process.env.TREND_RESEARCH_CRON_SECRET='test-only-secret';
 globalThis.fetch=async(input,init)=>{
  calls.push(String(input));
  assert.equal(init?.method,'POST');
  assert.equal(new Headers(init?.headers).get('authorization'),'Bearer test-only-secret');
  return String(input).includes('.netlify/functions/')?new Response(null,{status:202}):Response.json({status:'No staff subscriptions'});
 };
 try{
  await schedule();
  assert.equal(calls.length,1);
  await background(new Request('https://example.test',{method:'POST'}));
  await background(new Request('https://example.test',{method:'GET',headers:{authorization:'Bearer test-only-secret'}}));
  assert.equal(calls.length,1);
  await background(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer test-only-secret'}}));
  assert.equal(calls.length,2);
  assert.match(calls[1]!,/\/api\/trends\/research$/);
  globalThis.fetch=async()=>new Response(null,{status:503});
  await assert.rejects(schedule,/QUEUE_UNAVAILABLE/);
  await assert.rejects(background(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer test-only-secret'}})),/SWEEP_FAILED/);
 }finally{
  globalThis.fetch=originalFetch;
  if(prior===undefined)delete process.env.TREND_RESEARCH_CRON_SECRET;else process.env.TREND_RESEARCH_CRON_SECRET=prior;
 }
});

test('trend sweeps reserve time for settlement before the observed 30 second web timeout',async()=>{
 assert.equal(TREND_SWEEP_BUDGET_MS,23_000);
 const caller=new AbortController();
 const signal=trendSweepSignal(caller.signal);
 assert.equal(signal.aborted,false);
 caller.abort();
 assert.equal(signal.aborted,true);
 const expiry=trendSweepSignal(new AbortController().signal,5);
 await delay(25);
 assert.equal(expiry.aborted,true);
});
