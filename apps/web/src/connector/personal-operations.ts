import { z } from 'zod';
export const personalOperations = ['connection_status','marketplace_totals','team_counts','integration_counts'] as const;
export type PersonalOperation = typeof personalOperations[number];
export const personalRequest = z.discriminatedUnion('operation',[
  z.object({operation:z.literal('connection_status')}).strict(),
  z.object({operation:z.literal('team_counts')}).strict(),
  z.object({operation:z.literal('integration_counts')}).strict(),
  z.object({operation:z.literal('marketplace_totals'),start:z.string().datetime(),end:z.string().datetime()}).strict(),
]);
export function validWindow(start:string,end:string) {
  const a=Date.parse(start),b=Date.parse(end);
  return Number.isFinite(a)&&Number.isFinite(b)&&b>a&&b-a<=31*86400000;
}
// Only explicitly selected numeric aggregates cross the bridge.
export function financialTotals(r:{calls:number;monetized:number;converted:number;revenueCents:number;callsWithRevenue:number;payoutCents:number;callsWithPayout:number;costCents:number;callsWithCost:number}) {
  const value=(cents:number,covered:number)=>({reportedCents:covered===0?null:cents,coveredCalls:covered,coverage:covered===0?'UNKNOWN':covered===r.calls?'ALL_RECORDED_CALLS':'PARTIAL'});
  return {calls:r.calls,monetized:r.monetized,converted:r.converted,revenue:value(r.revenueCents,r.callsWithRevenue),payouts:value(r.payoutCents,r.callsWithPayout),costs:value(r.costCents,r.callsWithCost),source:'Loop-recorded marketplace totals; provider parity not established'};
}
