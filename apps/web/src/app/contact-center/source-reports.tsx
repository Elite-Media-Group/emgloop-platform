"use client";
import {useEffect,useState} from "react";
import {choices,defaultColumns,fields,milestoneFields,type Column,type ReportField} from "./source-report-model";
type Source={id:string;name:string;code:string;email:string};
type Config={cols:Column[];start_day:string;send_time:string;timezone:string;recipient:string;enabled:boolean;revision:number};
type Row=Partial<Record<ReportField,string>>;
type Run={id:string;day:string;count:number;state:string};
export function SourceReports({practice}:{practice:boolean}){
 const [sources,S]=useState<Source[]>([]),[source,X]=useState(""),[cols,K]=useState<Column[]>(defaultColumns),
 [start,A]=useState(new Date().toISOString().slice(0,10)),[time,T]=useState("08:00"),[tz,Z]=useState("America/New_York"),
 [recipient,E]=useState(""),[enabled,G]=useState(false),[revision,V]=useState(0),[busy,B]=useState(false),[message,M]=useState(""),
 [preview,P]=useState<{rows:Row[];cols:Column[];through:string}|null>(null),[history,H]=useState<Run[]>([]),
 [intake,I]=useState(""),[field,J]=useState<ReportField>("retained_date"),[value,Q]=useState("");
 async function api(op:string,p:Record<string,unknown>={},which=source){
   const r=await fetch("/contact-center/source-reports",{method:"POST",headers:{"Content-Type":"application/json","x-loop-report":"1"},body:JSON.stringify({op,source:which,...p}),cache:"no-store"});
   if(!r.ok)throw Error(r.status===403?"Access or recipient verification required. Only the previously tested EMG manager mailbox may receive the pilot schedule.":r.status===409?"Save the report configuration or refresh first.":"Report service unavailable. Pilot installation or validation may still be pending.");
   return r;
 }
 useEffect(()=>{
   if(practice)return;
   let live=true;
   api("sources").then(r=>r.json()).then(a=>{if(live)S(a);}).catch(e=>{if(live)M(e.message);});
   return()=>{live=false;};
 },[practice]);
 function apply(c:Config|null,s:Source|undefined){
   K(c?.cols||defaultColumns);A(c?.start_day||new Date().toISOString().slice(0,10));T(c?.send_time||"08:00");Z(c?.timezone||"America/New_York");
   E(c?.recipient||s?.email||"");G(c?.enabled||false);V(c?.revision||0);
 }
 async function select(id:string){
   X(id);P(null);H([]);I("");M("");B(true);
   try{
     if(!id){apply(null,undefined);return;}
     const c=await(await api("config",{},id)).json();
     apply(c,sources.find(s=>s.id===id));
     if(c)H(await(await api("history",{},id)).json());
   }catch(e){M(e instanceof Error?e.message:"Report unavailable.");}finally{B(false);}
 }
 async function save(e:React.FormEvent){
   e.preventDefault();if(!source||busy)return;B(true);M("");
   try{const c=await(await api("save",{cols,start,time,timezone:tz,recipient,enabled,revision})).json();apply(c,sources.find(s=>s.id===source));M("Saved report configuration.");P(null);H(await(await api("history")).json());}
   catch(e){M(e instanceof Error?e.message:"Report not saved.");}finally{B(false);}
 }
 async function show(){
   if(busy)return;B(true);M("");
   try{const result=await(await api("preview")).json();P(result);H(await(await api("history")).json());}catch(e){M(e instanceof Error?e.message:"Preview unavailable.");}finally{B(false);}
 }
 async function download(id?:string){
   if(busy)return;B(true);M("");
   try{const blob=await(await api(id?"download":"latest",id?{id}:{})).blob(),url=URL.createObjectURL(blob);
   const a=document.createElement("a");a.href=url;a.download="source-report.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
   catch(e){M(e instanceof Error?e.message:"Download unavailable.");}finally{B(false);}
 }
 async function milestone(e:React.FormEvent){
   e.preventDefault();if(busy||!intake)return;B(true);M("");
   try{await api("milestone",{intake,field,value});P(await(await api("preview")).json());M("Milestone recorded with an audit history.");Q("");}
   catch(e){M(e instanceof Error?e.message:"Milestone not recorded.");}finally{B(false);}
 }
 function move(i:number,offset:number){
   const a=[...cols],j=i+offset;if(j<0||j>=a.length)return;
   [a[i],a[j]]=[a[j]!,a[i]!];K(a);
 }
 if(practice)return <section><h2>Source reports</h2><p>Configure one cumulative report per source. Live delivery requires a verified report recipient. Preview and scheduled reports retain the same field order, latest explicit CRM milestones, and server-verified referral attribution.</p><p>In the internal workspace, choose a source to customize and preview its report.</p></section>;
 return <section>
   <h2>Source reports</h2>
   <p>Reports cover verified inbound referrals through yesterday, in the selected time zone. Personal contact data, case notes, recordings and files are not included. Older calls without verified parent-referral evidence are not counted.</p>
   <label>Reporting source<select disabled={busy} value={source} onChange={e=>select(e.target.value)}><option value="">Choose source</option>
    {sources.map(s=><option key={s.id} value={s.id}>{s.name} · {s.code}</option>)}</select></label>
   {source&&<>
    <form onSubmit={save}>
     <h3>Report columns</h3>
     {cols.map((c,i)=><div className="line" key={c.key}>
       <label className="grow">{c.key}<input value={c.label} required maxLength={60} onChange={e=>K(cols.map((x,j)=>j===i?{...x,label:e.target.value}:x))}/></label>
       <button type="button" disabled={i===0} onClick={()=>move(i,-1)}>Up</button>
       <button type="button" disabled={i===cols.length-1} onClick={()=>move(i,1)}>Down</button>
       <button type="button" disabled={cols.length===1} onClick={()=>K(cols.filter(x=>x.key!==c.key))}>Remove</button>
     </div>)}
     <label>Add column<select value="" onChange={e=>{if(e.target.value)K([...cols,{key:e.target.value as ReportField,label:e.target.value}]);}}><option value="">Choose approved field</option>{fields.filter(x=>!cols.some(c=>c.key===x)).map(x=><option key={x} value={x}>{x}</option>)}</select></label>
     <button type="button" onClick={()=>K(defaultColumns)}>Restore standard columns</button>
     <h3>Delivery schedule</h3>
     <label>Report start date<input type="date" value={start} onChange={e=>A(e.target.value)} required/></label>
     <label>Local send time<input type="time" value={time} onChange={e=>T(e.target.value)} required/></label>
     <label>Time zone<select value={tz} onChange={e=>Z(e.target.value)}>{["America/New_York","America/Chicago","America/Denver","America/Phoenix","America/Los_Angeles","America/Anchorage","Pacific/Honolulu","UTC"].map(t=><option key={t}>{t}</option>)}</select></label>
     <label>Verified reporting email<input type="email" value={recipient} onChange={e=>E(e.target.value)} required={enabled}/></label>
     <label><input type="checkbox" checked={enabled} onChange={e=>G(e.target.checked)}/> Enable daily pilot email (authenticated report access; existing verified EMG manager mailbox only)</label>
     <button className="primary" disabled={busy}>Save configuration</button>
    </form>
    {!!revision&&<><div className="row"><button type="button" disabled={busy} onClick={show}>Preview through yesterday</button><button type="button" disabled={busy} onClick={()=>download()}>Download updated CSV</button></div>
     {preview&&<>
       <p>{preview.rows.length} verified referrals through {preview.through}. Corrections made after an earlier report appear on the next delivery.</p>
       <div className="scroll"><table><thead><tr>{preview.cols.map(c=><th key={c.key}>{c.label}</th>)}</tr></thead><tbody>{preview.rows.slice(0,100).map(r=><tr key={r.intake_id}>{preview.cols.map(c=><td key={c.key}>{r[c.key]||"—"}</td>)}</tr>)}</tbody></table></div>
       {preview.rows.length>100&&<p>First 100 shown. CSV includes the full report.</p>}
       <form onSubmit={milestone}>
        <h3>Update intake milestone</h3>
        <label>Verified referral<select value={intake} required onChange={e=>I(e.target.value)}><option value="">Choose referral</option>{preview.rows.map(r=><option key={r.intake_id} value={r.intake_id}>{r.intake_id} · {r.intake_date}</option>)}</select></label>
        <label>Milestone<select value={field} onChange={e=>{J(e.target.value as ReportField);Q("");}}>{milestoneFields.map(x=><option key={x}>{x}</option>)}</select></label>
        {choices[field]?<label>Value<select value={value} onChange={e=>Q(e.target.value)}><option value="">Clear previous value</option>{choices[field]?.map(x=><option key={x}>{x}</option>)}</select></label>:<label>Actual date (clear to correct an incorrect date)<input type="date" value={value} onChange={e=>Q(e.target.value)}/></label>}
        <button className="primary" disabled={busy||!intake}>Record correction / milestone</button>
       </form>
     </>}
     <h3>Scheduled delivery log</h3>
     {history.length?history.map(r=><div className="line" key={r.id}><span className="grow">{r.day} · {r.count} referrals · {r.state}</span>{r.state==="Sent"&&<button type="button" onClick={()=>download(r.id)} disabled={busy}>Download snapshot</button>}</div>):<p>No scheduled deliveries for this configuration.</p>}
    </>}
   </>}
   {message&&<p role="status">{message}</p>}
 </section>;
}
