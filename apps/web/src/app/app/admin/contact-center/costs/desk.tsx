'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { calculate,initial,tiers,prices,features,validate,type Seat } from './model';
import { save } from './actions';
type RecordRow={company:string;agent:string;revision:number;data:Seat};
const money=(x:number|null)=>x===null?'Incomplete':x.toLocaleString('en-US',{style:'currency',currency:'USD'});
const pct=(x:number|null)=>x===null?'Unavailable':x.toFixed(1)+'%';
const ref=(x:string)=>x.toLowerCase().trim();
export default function CostDesk({period,today,records}:{period:string;today:string;records:RecordRow[]}){
  const router=useRouter();
  const [a,set]=useState<Seat>({...initial,input:0,output:0,transcription:0,assistance:0});
  const [company,C]=useState('');
  const [agent,A]=useState('');
  const [rev,R]=useState(0);
  const [notice,N]=useState('');
  const [busy,B]=useState(false);
  const [filter,F]=useState('');
  const [all,H]=useState(false);
  function load(r?:RecordRow){set(r?r.data:{...initial,input:0,output:0,transcription:0,assistance:0});C(r?r.company:'');A(r?r.agent:'');R(r?r.revision:0);N('')}
  function change(k:keyof Seat,v:string|number|boolean){set(old=>({...old,[k]:v,...(k==='trialStart' && !old.trialStart && v?{input:100,output:10,transcription:old.minutes,assistance:old.minutes}:{}),...(k==='minutes'?{transcription:old.transcription===old.minutes?Number(v):Math.min(old.transcription,Number(v)),assistance:old.assistance===old.minutes?Number(v):Math.min(old.assistance,Number(v))}:{})}));N('')}
  function field(k:keyof Seat,label:string){
    const val=a[k];
    return <label key={k}>{label}<input type={k==='trialStart'?'date':'number'} min={k==='trialStart'?undefined:0} step="any" value={String(val)} onChange={e=>change(k,typeof val==='number'?Number(e.target.value):e.target.value)}/></label>
  }
  function toggle(k:keyof Seat,label:string){return <label><input type="checkbox" checked={Boolean(a[k])} onChange={e=>change(k,e.target.checked)}/> {label}</label>}
  function preset(tier:number){set({...a,tier,subscription:'',input:[0,40,100][tier]!,output:[0,4,10][tier]!,transcription:tier?a.minutes:0,assistance:tier?a.minutes:0});N('')}
  let error='';
  try{validate(a)}catch(e){error=e instanceof Error?e.message:'Invalid input'}
  const date=period===today.slice(0,7)?today:period+'-01';
  const v=calculate(error?initial:a,date);
  const active=records.filter(r=>(!filter||r.company===filter)&&!r.data.archived);
  const totals=active.map(r=>calculate(r.data,date));
  const sum=(k:'revenue'|'cost'|'profit'|'spent'|'earned')=>totals.length&&totals.every(t=>t[k]!==null)?totals.reduce((n,t)=>n+t[k]!,0):null;
  async function persist(){
    if(!/^[a-z0-9][a-z0-9_. -]{0,59}$/.test(ref(company))||!/^[a-z0-9][a-z0-9_. -]{0,59}$/.test(ref(agent)))return N('Enter company and agent codes using letters, numbers, spaces, dots, dashes or underscores.');
    B(true);
    try{if(await save(period,ref(company),ref(agent),rev,a)){R(rev+1);N('Saved for '+period);router.refresh()}else N('This seat already exists or changed. Reopen its latest version below.')}
    catch{N('Save failed. Check permissions or reload before retrying.')}finally{B(false)}
  }
  return <section className="ccdesk">
    <style>{`
    .ccdesk{margin:20px 0;line-height:1.5;color:#172f42;background:#f1f5f8;border-radius:14px;padding:clamp(12px,2vw,24px)}
    .ccdesk h2,.ccdesk h3{color:#15384c;margin:16px 0 8px}
    .ccdesk .fields,.ccdesk .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px;margin:12px 0}
    .ccdesk label,.ccdesk small{font-size:13px;display:block}
    .ccdesk input:not([type=checkbox]),.ccdesk select{display:block;width:100%;box-sizing:border-box;background:white;color:#173349;border:1px solid #abc1d1;border-radius:6px;padding:9px;margin-top:4px}
    .ccdesk button,.ccdesk summary{cursor:pointer;font-weight:600}
    .ccdesk button{background:#164565;color:white;padding:8px 13px;border:0;border-radius:7px;margin:3px}
    .ccdesk button[aria-pressed=true]{background:#007467}
    .ccdesk .cards>div{background:#12334b;color:#e0f5ff;padding:15px;border-radius:9px}
    .ccdesk strong{display:block;font-size:21px;color:white}
    .ccdesk details{background:white;margin:9px 0;padding:13px;border:1px solid #dae4eb;border-radius:8px}
    .ccdesk table{width:100%;background:white;border-collapse:collapse;font-size:14px}
    .ccdesk td,.ccdesk th{padding:10px;text-align:left;border-bottom:1px solid #dbe4eb;white-space:nowrap}
    .ccdesk .warn{background:#fff0cd;color:#724008;padding:10px;border-radius:8px}
    `}</style>
    <h2>Seat ledger · {period}</h2>
    <label>Company<select value={filter} onChange={e=>F(e.target.value)}><option value="">All companies</option>{Array.from(new Set(records.map(r=>r.company))).map(x=><option key={x}>{x}</option>)}</select></label>
    {active.length?<><div className="cards">{[['Active agents',active.length],['Forecast revenue',money(sum('revenue'))],['Forecast cost',money(sum('cost'))],['Recorded revenue',money(sum('earned'))],['Recorded cost',money(sum('spent'))],['Recorded contribution',money(sum('profit'))]].map(([k,x])=><div key={k}>{k}<strong>{x}</strong></div>)}</div>
    {totals.some(x=>x.alerts.length>0)&&<p className="warn">{totals.filter(x=>x.alerts.length>0).length} seats have alerts. Review the rows below.</p>}</>:<p>No active seats saved. The example below is excluded from totals.</p>}
    {toggleArchive()}
    <div style={{overflowX:'auto'}}><table><thead><tr>{['Company / agent','Access','Minutes','Forecast contribution','Recorded contribution','Recorded margin','Alerts'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{records.filter(r=>(!filter||filter===r.company)&&(all||!r.data.archived)).map(r=>{
      const t=calculate(r.data,date);
      return <tr key={r.company+'/'+r.agent}><td><button onClick={()=>load(r)}>{r.company} / {r.agent}</button></td><td>{r.data.archived?'Archived':tiers[t.level]} {t.trial?'until '+t.expires:''}</td><td>{r.data.minutes}</td><td>{money(t.revenue-t.cost)}</td><td>{money(t.profit)}</td><td>{pct(t.actualMargin)}</td><td>{t.alerts.join(' · ')}</td></tr>
    })}</tbody></table></div>
    <h2>{rev?'Edit seat':'Model a seat'} <button onClick={()=>load()}>New seat</button></h2>
    <small>Use company and agent codes only. No caller information. Each month has its own records. Saving does not charge a card or grant access.</small>
    <fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
    <div className="fields"><label>Company code<input disabled={rev>0} value={company} onChange={e=>C(e.target.value)}/></label><label>Agent code<input disabled={rev>0} value={agent} onChange={e=>A(e.target.value)}/></label>
    <label>Phone provider<select value={a.carrier} onChange={e=>change('carrier',e.target.value)}><option>Telnyx</option><option>Twilio</option></select></label></div>
    {toggle('viaGrid','Include additional routing')}
    <p>Tier presets reset AI volumes and subscription overrides.</p>
    {tiers.map((x,i)=><button key={x} aria-pressed={a.tier===i} onClick={()=>preset(i)}>{x} · ${prices[i]}</button>)}
    <div className="fields">{field('minutes','Minutes so far')}{field('elapsed','Days observed')}{field('days','Days in forecast')}{field('trialStart','Trial start (optional)')}</div>
    <small>Trial access lasts 30 days. Pricing uses the active tier on {date} without proration. Enter actual trial AI usage below. For full-month modeling set both day counts equal.</small>
    {error?<p className="warn">{error}</p>:<>
    <div className="cards"><div>Forecast client bill<strong>{money(v.revenue)}</strong></div><div>Forecast cost<strong>{money(v.cost)}</strong></div><div>Contribution<strong>{money(v.revenue-v.cost)}</strong></div><div>Blended margin<strong>{pct(v.margin)}</strong></div><div>Software margin<strong>{pct(v.sm)}</strong></div></div>
    {v.alerts.length>0&&<p className="warn">{v.alerts.join(' · ')}</p>}
    <p>{tiers[v.level]} access {v.expires?'· Trial ends '+v.expires:''} · {features.slice(0,v.level+1).join(' · ')}</p>
    <details open><summary>Forecast breakdown</summary><div className="fields">{Object.entries({'Optional routing':v.grid,'Voice carrier':v.voice,'Recording and storage':v.recording,'Streaming':v.streaming,'Transcription':v.transcript,'AI text':v.tokens}).map(([k,x])=><label key={k}>{k}<b> {money(x*a.days/a.elapsed)}</b></label>)}<label>Monthly overhead <b>{money(v.fixed)}</b></label><label>Subscription <b>{money(v.subscription)}</b></label><label>AI overages <b>{money(v.extra)}</b></label></div>
    <small>Usage projects linearly. Overhead budgets include data, hosting, backup and monitoring. No labor, fees or taxes. Telecom markup applies to routing and voice only.</small></details></>}
    <details><summary>AI usage, storage and allowances</summary>
    <div className="fields">{field('input','Input tokens (millions)')}{field('output','Output tokens (millions)')}{field('transcription','Transcribed minutes')}{field('assistance','Live assist minutes')}{field('storageGB','Recorded storage GB')}{field('retention','Twilio retention months')}{field('proCap','Pro transcription limit')}{field('enterpriseCap','Enterprise transcription limit')}{field('assistPro','Pro live limit')}{field('assistEnterprise','Enterprise live limit')}{field('transcriptRate','Extra transcription $/min')}{field('assistRate','Extra live $/min')}</div>
    {toggle('overages','Model AI overages outside trial')}
    <small>Storage GB is tracked separately. Forecast uses $0.012 per two-channel transcription minute and $0.75 / $4.50 per million input / output tokens. Core excludes AI.</small></details>
    <details><summary>Pricing and margin alerts</summary><div className="fields">{field('subscription','Subscription override ($)')}{field('trialFee','Trial subscription ($)')}{field('markup','Telecom markup %')}{field('target','Margin target %')}{field('gridRate','Optional routing $/min')}{field('telnyxRate','Telnyx $/min')}{field('twilioRate','Twilio $/min')}</div></details>
    <details><summary>Recorded costs and revenue · manual USD totals</summary>
    <p>Enter verified amounts for the period to date. Use zero only for confirmed zero costs. Include recordings and streaming in carrier costs. Avoid counting items twice.</p>
    <div className="fields">{field('gridActual','Optional routing')}{field('voiceActual','Voice and recording')}{field('aiActual','AI and transcription')}{field('infraActual','Hosting, storage and other')}{field('billed','Revenue billed')}</div>
    {!error&&<p>Recorded spend {money(v.spent)} · Contribution {money(v.profit)} · Margin {pct(v.actualMargin)}</p>}</details>
    {rev>0&&toggle('archived','Archive and exclude this seat from totals')}
    <button disabled={!!error||busy} onClick={persist}>{busy?'Saving…':'Save seat for '+period}</button> <span role="status">{notice}</span>
    </fieldset>
  </section>;
  function toggleArchive(){return <label><input type="checkbox" checked={all} onChange={e=>H(e.target.checked)}/> Show archived seats</label>}
}
