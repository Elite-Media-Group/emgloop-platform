export const tiers = ['Core','Professional','Enterprise'] as const;
export const prices = [199,399,599] as const;
export const features = ['CRM, recording, callbacks and intake','Transcription, live assistance and follow-ups','QA, coaching, attribution and custom integrations'];
export const initial = {
  tier: 0, carrier: 'Telnyx', viaGrid: false, minutes: 7480, markup: 30, target: 50,
  trialStart: '', trialFee: 0, gridRate: 0.04, telnyxRate: 0.0092, twilioRate: 0.0125,
  proCap: 4000, enterpriseCap: 8000, assistPro: 3000, assistEnterprise: 7500,
  transcriptRate: 0.025, assistRate: 0.035, overages: false, elapsed: 30, days: 30,
  input: 40, output: 4, transcription: 7480, assistance: 7480, retention: 3,
  gridActual: '', voiceActual: '', infraActual: '', aiActual: '', billed: '', storageGB: 0,
  subscription: '', archived: false
};
export type Seat = typeof initial;
export function validate(raw: unknown): Seat {
  if (!raw || typeof raw !== 'object') throw Error('Missing settings');
  const x = raw as Record<string,unknown>;
  for (const [k,v] of Object.entries(initial)) {
    const z=x[k];
    if (typeof z!==typeof v || (typeof z==='number' && (!Number.isFinite(z)||z<0||z>10000000))) throw Error('Invalid '+k);
    if(typeof z==='string' && !['carrier','trialStart'].includes(k) && z!=='' && !/^\d{1,9}(\.\d{1,6})?$/.test(z)) throw Error('Invalid amount');
  }
  const a=raw as Seat;
  if(![0,1,2].includes(a.tier)||!['Twilio','Telnyx'].includes(a.carrier)||a.target>100||a.markup>1000||a.elapsed<1||a.days<a.elapsed||a.days>31||a.assistance>a.minutes||a.transcription>a.minutes) throw Error('Check usage, plan and reporting days');
  if(a.trialStart && (!/^\d{4}-\d{2}-\d{2}$/.test(a.trialStart)||!Number.isFinite(Date.parse(a.trialStart))||new Date(a.trialStart).toISOString().slice(0,10)!==a.trialStart)) throw Error('Invalid date');
  return Object.fromEntries(Object.keys(initial).map(k=>[k,x[k]])) as Seat;
}
export function calculate(a:Seat,today:string){
  const start=Date.parse(a.trialStart), until=start+30*86400000;
  const trial=start<=Date.parse(today)&&Date.parse(today)<until;
  const level=trial?2:a.tier;
  const tw=a.carrier==='Twilio';
  const cap=level===2?a.enterpriseCap:a.proCap;
  const live=level===2?a.assistEnterprise:a.assistPro;
  const factor=a.days/a.elapsed;
  const grid=a.viaGrid?a.minutes*a.gridRate:0;
  const voice=a.minutes*(tw?a.twilioRate:a.telnyxRate);
  const recording=a.minutes*(tw?0.0025+0.0005*a.retention:0.002);
  const streaming=level?a.assistance*(tw?0.0044:0.0035):0;
  const transcript=level?a.transcription*0.012:0;
  const tokens=level?a.input*0.75+a.output*4.5:0;
  const fixed=[35,65,120][level]!;
  const variable=recording+streaming+transcript+tokens;
  const extra=(level && a.overages && !trial)?Math.max(0,a.transcription*factor-cap)*a.transcriptRate+Math.max(0,a.assistance*factor-live)*a.assistRate:0;
  const subscription=trial?a.trialFee:(a.subscription===''?prices[a.tier]!:Number(a.subscription));
  const cost=(grid+voice+variable)*factor+fixed;
  const revenue=subscription+(grid+voice)*factor*(1+a.markup/100)+extra;
  const margin=revenue>0?100*(revenue-cost)/revenue:null;
  const software=subscription+extra;
  const sm=software>0?100*(software-variable*factor-fixed)/software:null;
  const actual=[a.gridActual,a.voiceActual,a.infraActual,a.aiActual];
  const spent=actual.includes('')?null:actual.reduce((sum,x)=>sum+Number(x),0);
  const earned=a.billed===''?null:Number(a.billed);
  const profit=spent===null||earned===null?null:earned-spent;
  const actualMargin=profit!==null&&earned!==null&&earned>0?100*profit/earned:null;
  return {trial,expires:a.trialStart?new Date(until).toISOString().slice(0,10):'',level,cap,live,grid,voice,recording,streaming,transcript,tokens,fixed,extra,subscription,cost,revenue,margin,sm,spent,earned,profit,actualMargin,
    alerts:[sm===null||sm<a.target?'Software margin below target or unavailable':'',
      actualMargin!==null&&actualMargin<a.target?'Recorded margin below target':'',
      level&&a.transcription*factor>cap?'Transcription above allowance':'',
      level&&a.assistance*factor>live?'Live assistance above allowance':'',
      trial?'Enterprise trial active':'',revenue<cost?'Forecast loss':''].filter(Boolean)};
}