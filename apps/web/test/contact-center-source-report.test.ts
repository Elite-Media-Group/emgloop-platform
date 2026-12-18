import {test} from "node:test";
import assert from "node:assert/strict";
import {columns,csv,makeRows,scheduleDue,validateMilestone,defaultColumns} from "../src/app/contact-center/source-report-model.ts";
const source="emg",tz="America/New_York";
test("one row per trusted intake and source, corrections retain explicit dates; no PII columns",()=>{
 const a={id:"1",sourceId:source,firmCode:"CODE",campaign:"SSDI",arrival:"2026-12-16T23:00:00Z",logged:"2026-12-17T00:00:00Z",outcome:"Spoke with contact",complete:true};
 const rows=makeRows([a,a,{...a,id:"2",sourceId:"other"}],[{intake:"1",field:"retained_date",value:"2026-12-17"},{intake:"1",field:"retained_date",value:""}],source,"2026-12-01","2026-12-16",tz);
 assert.equal(rows.length,1);assert.equal(rows[0]?.intake_date,"2026-12-16");assert.equal(rows[0]?.contacted_date,"2026-12-16");assert.equal(rows[0]?.retained_date,"");
 assert.throws(()=>columns([{key:"caller_primary_phone",label:"phone"}]));
 assert.throws(()=>columns([{key:"email",label:"email"}]));
 assert.throws(()=>validateMilestone("retained_date","2026-12-18","2026-12-16","2026-12-17"));
});
test("custom labels/order, formula-safe cells, and daily local-time cutoff",()=>{
 const c=columns([{key:"firm_code",label:"Firm Code"},{key:"intake_id",label:"Referral"}]);
 assert.equal(csv(c,[{firm_code:"=1+1",intake_id:"abc"}]),'"Firm Code","Referral"\r\n"\'=1+1","abc"\r\n');
 assert.throws(()=>columns([...defaultColumns,{key:"intake_id",label:"extra"}]));
 assert.equal(scheduleDue(new Date("2026-12-17T12:59:00Z"),tz,"08:00","2026-12-16"),null);
 assert.deepEqual(scheduleDue(new Date("2026-12-17T13:00:00Z"),tz,"08:00","2026-12-16"),{day:"2026-12-17",through:"2026-12-16"});
 // DST fall back uses a single local-date identity irrespective of repeated hour.
 assert.equal(scheduleDue(new Date("2026-11-01T05:35:00Z"),tz,"01:30","2026-10-31")?.day,
  scheduleDue(new Date("2026-11-01T06:35:00Z"),tz,"01:30","2026-10-31")?.day);
});
