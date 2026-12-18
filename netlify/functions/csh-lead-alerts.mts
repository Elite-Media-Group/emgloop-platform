export default async () => {
  const secret = process.env.LOOP_CSH_ALERT_JOB_SECRET;
  if (!secret) return;
  const response = await fetch('https://app.emgloop.com/api/intakes/consumer-support-help-alerts', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + secret },
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error('CSH_LEAD_ALERT_JOB_UNAVAILABLE');
};
export const config = { schedule: '* * * * *' };
