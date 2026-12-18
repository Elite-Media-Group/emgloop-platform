"use client";
import {useEffect,useState} from "react";
type Document={id:string;name:string;received:boolean};
type Row={id:string;folder:string;checklist:string;state:string;name:string|null;expires:string;created:string;uploaded:string|null};
export function SecureReturns({item,folder,documents,manager,practice}:{
 item:string;folder:string;documents:Document[];manager:boolean;practice:boolean
}){
 const [rows,R]=useState<Row[]>([]),[selected,S]=useState(""),[busy,B]=useState(false),[note,N]=useState(""),
 [ready,E]=useState(false),[synthetic,Y]=useState(false),[secret,K]=useState<{link:string;pin:string}|null>(null);
 async function send(payload:Record<string,unknown>){
   const res=await fetch("/contact-center/return-requests",{method:"POST",headers:{"x-loop-document":"1","Content-Type":"application/json"},body:JSON.stringify({item,...payload}),cache:"no-store"});
   if(!res.ok)throw Error(res.status===409?"A request is already open or the record changed. Refresh.":res.status===429?"Request limit reached.":"Secure return is unavailable or access changed.");
   return res;
 }
 useEffect(()=>{
   if(practice)return;
   let active=true;
   send({op:"list"}).then(r=>r.json()).then(data=>{if(active){R(data);E(true);}}).catch(()=>{if(active)E(false);});
   return()=>{active=false;};
 },[item,practice]);
 async function refresh(){
   if(busy)return;B(true);N("");
   try{R(await(await send({op:"list"})).json());E(true);}catch(e){N(e instanceof Error?e.message:"Unable to refresh.");}finally{B(false);}
 }
 async function create(){
   if(busy||!selected||!synthetic)return;B(true);N("");K(null);
   try{
     const result=await(await send({op:"create",folder,checklist:selected,synthetic:true})).json();
     R(result.rows);K({link:location.origin+"/contact-center/return-upload#"+result.token,pin:result.pin});
     N("One-use link expires in 24 hours. Share only with the consenting test recipient. Provide the code separately.");
   }catch(e){N(e instanceof Error?e.message:"Unable to create return link.");}finally{B(false);}
 }
 async function update(id:string,op:"revoke"|"review",decision?:"Received"|"Rejected"){
   if(busy)return;
   if(op==="review"&&!confirm(decision==="Received"?"Confirm you independently scanned and verified this fictional file belongs to this checklist item.":"Reject this fictional upload and leave the document outstanding?"))return;
   B(true);N("");
   try{R(await(await send({op,id,decision,reviewed:true})).json());if(op==="revoke")K(null);
     N("Request updated. Refresh the contact to see the checklist update.");
   }catch(e){N(e instanceof Error?e.message:"Unable to update.");}finally{B(false);}
 }
 async function download(row:Row){
   if(busy)return;B(true);N("");
   try{const blob=await(await send({op:"download",id:row.id})).blob(),url=URL.createObjectURL(blob);
      const a=document.createElement("a");a.href=url;a.download=row.name||"test-document";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
   }catch(e){N(e instanceof Error?e.message:"Unavailable.");}finally{B(false);}
 }
 return <section>
   <h3>Secure document return</h3>
   {practice?<p>Internal pilot: create a private, expiring upload link for an outstanding checklist item. Incoming files are attached to the selected contact and intake, pending manager review.</p>:<>
     <p>Fictional pilot files only. Public uploads are encrypted and quarantined until manager review. Never send a code in the same message as the link.</p>
     <button type="button" disabled={busy} onClick={refresh}>Refresh request status</button>
     {!ready&&<p>The secure return pilot is not enabled for this session.</p>}
     {ready&&<>
      <label>Outstanding document <select value={selected} onChange={e=>S(e.target.value)}><option value="">Select checklist item</option>
       {documents.filter(d=>!d.received).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label><input type="checkbox" checked={synthetic} onChange={e=>Y(e.target.checked)}/> This is a consenting fictional test.</label>
      <button type="button" className="primary" disabled={busy||!synthetic||!selected} onClick={create}>Create one-time upload link</button>
      {secret&&<div className="note"><p>Copy these now. Link and code cannot be recovered.</p>
       <label>Private upload link<input readOnly value={secret.link}/></label>
       <button type="button" onClick={()=>navigator.clipboard.writeText(secret.link).then(()=>N("Link copied.")).catch(()=>N("Select and copy the link."))}>Copy link</button>
       <label>Separate access code<input readOnly value={secret.pin}/></label>
       <button type="button" onClick={()=>navigator.clipboard.writeText(secret.pin).then(()=>N("Code copied.")).catch(()=>N("Select and copy the code."))}>Copy code</button>
       <button type="button" onClick={()=>K(null)}>Hide secrets</button>
      </div>}
      {rows.map(row=><div className="line" key={row.id}>
       <div className="grow"><b>{documents.find(d=>d.id===row.checklist)?.name||"Requested document"}</b><small>{row.state} · {row.folder==="General"?"General files":"Intake "+row.folder} {row.name?"· "+row.name:""}</small></div>
       {row.state==="Requested"&&<button type="button" disabled={busy} onClick={()=>update(row.id,"revoke")}>Revoke link</button>}
       {(row.state==="Received"||(manager&&row.state==="Quarantined"))&&<button type="button" disabled={busy} onClick={()=>download(row)}>{row.state==="Quarantined"?"Download for offline scan":"Download file"}</button>}
       {manager&&row.state==="Quarantined"&&<><button type="button" disabled={busy} onClick={()=>update(row.id,"review","Received")}>Accept scanned file</button><button type="button" disabled={busy} onClick={()=>update(row.id,"review","Rejected")}>Reject</button></>}
      </div>)}
     </>}
   </>}
   {note&&<p role="status">{note}</p>}
 </section>;
}
