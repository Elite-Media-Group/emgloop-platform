export default async()=>{
 const secret=process.env.LOOP_CENTER_TELECOM_CRON_SECRET;
 if(!secret||process.env.LOOP_CENTER_TELECOM_SYNC!=="enabled")return;
 const r=await fetch("https://app.emgloop.com/contact-center/telecom-jobs",{method:"POST",headers:{authorization:"Bearer "+secret},signal:AbortSignal.timeout(50_000)});
 if(!r.ok)throw Error("CONTACT_CENTER_TELECOM_SYNC_UNAVAILABLE");
};
export const config={schedule:"*/30 * * * *"};
