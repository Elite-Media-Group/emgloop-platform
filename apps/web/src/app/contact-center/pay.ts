import "server-only";
import { prisma } from "@emgloop/database";
import type { DB } from "./server";

// Contact Center uses QuickBooks exclusively. The former sandbox columns and
// ledger stay intact for audit history, but are never a real balance or credit.
export type Profile = {
  company: string;
  email: string;
  name: string;
  line: string;
  city: string;
  state: string;
  zip: string;
  country: string;
};
type Account = {
  profile: Partial<Profile>;
  revision: number;
  requested: string | null;
};
export async function account(db: DB, firm: string): Promise<Account> {
  const [a] = await db.$queryRaw<Account[]>`
    SELECT profile,revision,requested FROM loop_center.billing WHERE firm=${firm}`;
  return a ?? { profile: {}, revision: 0, requested: null };
}
type InvoiceSummary = { period: string; invoice: string | null; due: string | null; total: number | null; open: number | null; asOf: string | null; lines: { description: string; amount: number }[]; payments: { date: string; amount: number }[] | null };
export async function billingView(firm: string) {
  const profile = await account(prisma, firm);
  // Expose only posted records explicitly bound to this firm, with a matching
  // QuickBooks customer and remote ID. Never expose accounting-wide snapshots,
  // other customer records, draft data, or hosted payment tokens.
  try {
    const invoices = await prisma.$queryRaw<InvoiceSummary[]>`
      SELECT d.data->'center'->>'period' period,
        i.value->>'num' invoice, i.value->>'due' due,
        (i.value->>'total')::float8 total, (i.value->>'open')::float8 open,
        CASE WHEN i.value IS NOT NULL THEN a.current_book->>'date' END "asOf",
        coalesce((SELECT jsonb_agg(jsonb_build_object('description', l->>'description', 'amount', l->'amount')) FROM jsonb_array_elements(coalesce(i.value->'lines','[]'::jsonb)) l),'[]'::jsonb) lines,
        CASE WHEN i.value IS NOT NULL AND jsonb_typeof(a.current_book->'payments')='array' THEN
          coalesce((SELECT jsonb_agg(jsonb_build_object('date', p->>'date', 'amount', p->'amount') ORDER BY p->>'date' DESC)
            FROM jsonb_array_elements(a.current_book->'payments') p WHERE p->>'invoice'=d.remote_id AND p->>'customer'=d.data->>'customer'),'[]'::jsonb)
        END payments
      FROM loop_center.firms f
      JOIN loop_books.drafts d ON d.org=f.org AND d.data->'center'->>'firm'=f.id AND d.status='Recorded' AND d.remote_id IS NOT NULL
      JOIN loop_books.account a ON a.org=f.org
      LEFT JOIN LATERAL (
        SELECT value FROM jsonb_array_elements(coalesce(a.current_book->'invoices','[]'::jsonb))
        WHERE value->>'id'=d.remote_id AND value->>'customer'=d.data->>'customer'
        LIMIT 1
      ) i ON true
      WHERE f.id=${firm}
      ORDER BY d.data->'center'->>'period' DESC LIMIT 24`;
    return { ...profile, invoices, invoiceStatusUnavailable: false };
  } catch {
    return { ...profile, invoices: [] as InvoiceSummary[], invoiceStatusUnavailable: true };
  }
}
export type Bill = Awaited<ReturnType<typeof billingView>>;
