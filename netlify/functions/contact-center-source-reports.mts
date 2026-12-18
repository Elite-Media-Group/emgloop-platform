export default async()=>{
 const secret=process.env.LOOP_CENTER_REPORT_CRON_SECRET;
 if(!secret||process.env.LOOP_CENTER_SOURCE_REPORT_PILOT!=="enabled")return;
 const response=await fetch("https://app.emgloop.com/contact-center/source-report-jobs",{method:"POST",headers:{authorization:"Bearer "+secret},signal:AbortSignal.timeout(55_000)});
 if(!response.ok)throw Error("CONTACT_CENTER_REPORT_JOB_UNAVAILABLE");
};
export const config={schedule:"*/15 * * * *"};
