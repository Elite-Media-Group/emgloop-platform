import { sum, type Invoice, type Line, type CenterSource } from "./model";
export type CenterReview = {
  firm: string;
  name: string;
  plan: string;
  seats: number;
  period: string;
  revision: number;
  firmRevision: number;
  carrier: number;
  routing: number;
};
function verifiedAmount(n: unknown) {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1e7)
    throw Error("Invalid reviewed amount");
  return n;
}
function money(n: unknown) { return Math.round(verifiedAmount(n) * 100) / 100; }
// Carrier/routing costs are provider costs, not the client-facing marked-up
// quantities. Number rental must not be included in them. Staff verifies this.
export function centerLines(review: CenterReview, agreed: { subscription: number; did: number; overage: number }, items: { subscription: string; telco: string; did: string; overage: string }): Line[] {
  const costs = [
    [items.subscription, "Contact Center subscription · " + review.period, money(agreed.subscription)],
    [items.telco, "Verified carrier and routing usage + 30% · " + review.period, money((verifiedAmount(review.carrier) + verifiedAmount(review.routing)) * 1.3)],
    [items.did, "Verified DID rental at cost · " + review.period, money(agreed.did)],
    [items.overage, "Approved additional usage · " + review.period, money(agreed.overage)],
  ] as const;
  return costs.filter(([, , amount]) => amount > 0).map(([item, description, amount]) => ({ item, description, amount, name:"", qty:1, rate:amount }));
}
export function centerInvoice(review: CenterReview, input: { customer: string; date: string; due: string; subscription: number; did: number; overage: number; items: { subscription: string; telco: string; did: string; overage: string }; ach: boolean }): Invoice {
  const lines = centerLines(review,input,input.items), total = sum(lines.map(x=>x.amount));
  if (!lines.length) throw Error("No billable amount");
  const center: CenterSource = { firm: review.firm, period: review.period, revision: review.revision, firmRevision: review.firmRevision };
  return { id:"", customer:input.customer, name:"", num:"", date:input.date, due:input.due, total, open:total, lines, center, ...(input.ach ? { ach:true } : {}) };
}
