// Minimal reporting fields. Phone, email, age, transcript, file data and
// screening answers are deliberately unavailable in the external-source pilot.
export const fields=[
 "intake_id","intake_date","contacted_date","intakecompleted_date","client_refused_help_date",
 "case_wanted_date","case_rejected_date","disqualification_status","lead_status","firm_code",
 "invalid_reason","retained_date","filed_date","drop_case_date","campaignid","ssa_completed_date"
] as const;
export type ReportField=typeof fields[number];
export type Column={key:ReportField;label:string};
export const defaultColumns:Column[]=fields.map(key=>({key,label:key}));
export const milestoneFields=fields.filter(x=>!["intake_id","intake_date","firm_code","campaignid"].includes(x));
export type Milestone={intake:string;field:ReportField;value:string};
export type Referral={id:string;sourceId:string;firmCode:string;campaign:string;arrival:string;logged:string;outcome?:string;complete?:boolean};
export function localDate(now:Date,tz:string){
  const part=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now).map(x=>[x.type,x.value]));
  return {day:part.year+"-"+part.month+"-"+part.day,time:part.hour+":"+part.minute};
}
export function prevDay(day:string){const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10);}
export function validDay(value:string){return /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;}
export function columns(input:unknown):Column[]{
  if(!Array.isArray(input)||!input.length||input.length>fields.length)throw Error("Select report columns");
  const keys=new Set<string>(), labels=new Set<string>();
  return input.map(x=>{
    if(!x||!fields.includes(x.key)||typeof x.label!=="string")throw Error("Invalid report field");
    const label=x.label.trim();
    if(!/^[a-zA-Z0-9_ ()/.-]{1,60}$/.test(label)||/^[=-]/.test(label)||keys.has(x.key)||labels.has(label.toLowerCase()))throw Error("Invalid or duplicate column");
    keys.add(x.key);labels.add(label.toLowerCase());return {key:x.key,label};
  });
}
export const choices:Partial<Record<ReportField,readonly string[]>>={
  disqualification_status:["Not reviewed","Qualified","Disqualified","Review required"],
  lead_status:["New","Contacted","In review","Wanted","Rejected","Retained","Filed","Dropped","Closed"],
  invalid_reason:["Duplicate","Incorrect contact","Outside criteria","Unavailable","Other approved reason"]
};
export function validateMilestone(field:unknown,value:unknown,first:string,today:string){
  if(typeof field!=="string"||!milestoneFields.includes(field as ReportField)||typeof value!=="string")throw Error("Unsupported milestone");
  if(value==="")return {field:field as ReportField,value};
  const options=choices[field as ReportField];
  if(options?!options.includes(value):!validDay(value)||value<first||value>today)throw Error("Invalid milestone date or value");
  return {field:field as ReportField,value};
}
export function makeRows(referrals:Referral[],milestones:Milestone[],source:string,start:string,end:string,tz:string){
  if(!validDay(start)||!validDay(end)||start>end) return [];
  const rows=new Map<string,Partial<Record<ReportField,string>>>();
  for(const r of referrals){
    if(r.sourceId!==source||rows.has(r.id))continue;
    const arrival=localDate(new Date(r.arrival),tz).day,logged=localDate(new Date(r.logged),tz).day;
    if(arrival<start||arrival>end)continue;
    rows.set(r.id,{intake_id:r.id,intake_date:arrival,contacted_date:r.outcome==="Spoke with contact"?logged:"",
      intakecompleted_date:r.complete?logged:"",firm_code:r.firmCode,campaignid:r.campaign});
  }
  // Milestones are already ordered by occurrence/identity. Corrections (even
  // clearing a value) override a prior value without deleting earlier events.
  for(const m of milestones)if(milestoneFields.includes(m.field)&&rows.has(m.intake))rows.get(m.intake)![m.field]=m.value;
  return [...rows.values()];
}
export function csv(c:Column[],rows:Partial<Record<ReportField,string>>[]){
  const safe=(v:string)=>'"'+(/^[\s]*[=+\-@\t\r]/.test(v)?"'"+v:v).replace(/"/g,'""')+'"';
  return [c.map(x=>safe(x.label)),...rows.map(row=>c.map(x=>safe(row[x.key]||"")))].map(x=>x.join(",")).join("\r\n")+"\r\n";
}
export function scheduleDue(now:Date,tz:string,time:string,createdDay:string){
  const local=localDate(now,tz);
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time)&&local.day>createdDay&&local.time>=time?{day:local.day,through:prevDay(local.day)}:null;
}
