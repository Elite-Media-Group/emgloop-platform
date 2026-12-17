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
export async function billingView(firm: string) {
  return account(prisma, firm);
}
export type Bill = Awaited<ReturnType<typeof billingView>>;
