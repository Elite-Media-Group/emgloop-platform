"use client";
import {useEffect,useState,useRef} from "react";
import {validDocument} from "../file-policy";
export default function ReturnUpload(){
  const [token,T]=useState(""),[code,C]=useState(""),[file,F]=useState<File|null>(null),
   [synthetic,S]=useState(false),[busy,B]=useState(false),[message,M]=useState(""),[done,D]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const value=window.location.hash.slice(1);
    if(/^[a-zA-Z0-9_-]{43}$/.test(value))T(value);
    history.replaceState(null,"",location.pathname);
  },[]);
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(!file||busy||!token||!synthetic)return;
    B(true);M("");
    try{
      if(file.size>2097152||!validDocument(file.name,new Uint8Array(await file.arrayBuffer())))throw Error("Select a PDF, PNG or JPG, up to 2 MB, with a simple filename.");
      const r=await fetch("/contact-center/return-upload/api",{method:"POST",cache:"no-store",headers:{
        "x-return-token":token,"x-return-code":code,"x-file-name":encodeURIComponent(file.name),"x-return-synthetic":"1"
      },body:file});
      if(!r.ok)throw Error("Upload could not be confirmed. Check your code or request a new link.");
      D(true);T("");C("");F(null);if(input.current)input.current.value="";
    }catch(e){M(e instanceof Error?e.message:"Upload unavailable.");}finally{B(false);}
  }
  return <main style={{maxWidth:520,margin:"8vh auto",padding:"24px",fontFamily:"system-ui"}}>
    <h1>EMG Loop · document return</h1>
    <p>This is an isolated internal test. Do not upload identification, medical, personal or real client documents.</p>
    {done?<p role="status">Test file received for review. You may close this page.</p>:!token?<p>Open the private link shared by your test agent.</p>:<form onSubmit={submit}>
      <label style={{display:"block",marginBottom:16}}>Separate access code
        <input value={code} onChange={e=>C(e.target.value)} inputMode="numeric" autoComplete="off" pattern="[0-9]{8}" maxLength={8} required style={{display:"block",width:"100%",padding:12}}/>
      </label>
      <label style={{display:"block",marginBottom:16}}>Choose a fictional PDF or photo (2 MB max)
        <input type="file" accept=".pdf,.jpg,.jpeg,.png" ref={input} onChange={e=>F(e.currentTarget.files?.[0]||null)} required style={{display:"block",marginTop:8,width:"100%"}}/>
      </label>
      <label><input type="checkbox" checked={synthetic} onChange={e=>S(e.target.checked)} required/> I confirm this file is fictional test data.</label>
      <button type="submit" disabled={busy||!synthetic||code.length!==8||!file} style={{display:"block",padding:12,marginTop:16,width:"100%"}}>{busy?"Uploading…":"Submit test file"}</button>
      {message&&<p role="alert">{message}</p>}
    </form>}
  </main>;
}
