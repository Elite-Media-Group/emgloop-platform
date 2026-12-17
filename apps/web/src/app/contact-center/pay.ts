import "server-only";
import { prisma } from "@emgloop/database";
import { check, Issue } from "./domain";
import type { DB } from "./server";
export const origin = "https://contact.emgloop.com";
export const sandbox = () =>
  Boolean(
    process.env.LOOP_CENTER_STRIPE_KEY?.startsWith("sk_test_") &&
    process.env.LOOP_CENTER_STRIPE_WEBHOOK?.startsWith("whsec_"),
  );
export async function stripe<T>(
  path: string,
  data?: Record<string, string>,
  key?: string,
): Promise<T> {
  check(sandbox(), "Payment processing has not been connected.");
  const res = await fetch("https://api.stripe.com/v1/" + path, {
    method: data ? "POST" : "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
    headers: {
      Authorization: "Bearer " + process.env.LOOP_CENTER_STRIPE_KEY,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: data ? new URLSearchParams(data) : undefined,
  });
  if (!res.ok)
    throw new Issue(
      "Payment service unavailable. Verify your payment settings before retrying.",
    );
  return (await res.json()) as T;
}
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
  customer: string | null;
  subscription: string | null;
  auto_enabled: boolean;
  threshold: number;
  amount: number;
  requested: string | null;
};
type Payment = { ref: string; kind: string; amount: number; at: string };
type Card = {
  id: string;
  card: { brand: string; last4: string; exp_month: number; exp_year: number };
};
export async function account(db: DB, firm: string) {
  const [a] = await db.$queryRaw<
    Account[]
  >`SELECT * FROM loop_center.billing WHERE firm=${firm}`;
  return (
    a ?? {
      profile: {},
      revision: 0,
      customer: null,
      subscription: null,
      auto_enabled: false,
      threshold: 2000,
      amount: 20000,
      requested: null,
    }
  );
}
export async function balance(db: DB, firm: string) {
  const [row] = await db.$queryRaw<
    { n: string }[]
  >`SELECT coalesce(sum(delta),0)::text n FROM loop_center.ledger WHERE firm=${firm}`;
  return Number(row!.n);
}
export async function billingView(firm: string) {
  const a = await account(prisma, firm),
    connected = sandbox();
  const payments = await prisma.$queryRaw<
    Payment[]
  >`SELECT ref,kind,amount::float8 amount,to_char(created AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM loop_center.ledger WHERE firm=${firm} ORDER BY created DESC LIMIT 50`;
  let methods: Card[] = [],
    primary = "",
    renewal = "",
    status = "",
    warning = "";
  if (connected && a.customer)
    try {
      const [c, list] = await Promise.all([
        stripe<{ invoice_settings: { default_payment_method: string | null } }>(
          "customers/" + a.customer,
        ),
        stripe<{ data: Card[] }>(
          "customers/" + a.customer + "/payment_methods?type=card&limit=100",
        ),
      ]);
      primary = c.invoice_settings.default_payment_method || "";
      methods = list.data.map((x) => ({
        id: x.id,
        card: {
          brand: x.card.brand,
          last4: x.card.last4,
          exp_month: x.card.exp_month,
          exp_year: x.card.exp_year,
        },
      }));
      if (a.subscription) {
        const sub = await stripe<{
          status: string;
          current_period_end?: number;
          items: { data: { current_period_end?: number }[] };
        }>("subscriptions/" + a.subscription);
        const end =
          sub.current_period_end ?? sub.items.data[0]?.current_period_end;
        if (end) renewal = new Date(end * 1000).toISOString();
        status = sub.status;
      }
    } catch {
      warning = "Unable to refresh payment details. Try again later.";
    }
  return {
    revision: a.revision,
    profile: a.profile,
    requested: a.requested,
    auto: a.auto_enabled,
    threshold: a.threshold / 100,
    amount: a.amount / 100,
    balance: (await balance(prisma, firm)) / 100,
    connected,
    methods,
    primary,
    renewal,
    status,
    warning,
    payments,
    wire: process.env.LOOP_CENTER_WIRE_INSTRUCTIONS || "",
  };
}
export type Bill = Awaited<ReturnType<typeof billingView>>;
export async function recharge(firm: string, ref: string) {
  if (!sandbox()) return;
  const a = await account(prisma, firm);
  if (
    !a.auto_enabled ||
    !a.customer ||
    (await balance(prisma, firm)) >= a.threshold
  )
    return;
  const customer = await stripe<{
    invoice_settings: { default_payment_method: string | null };
  }>("customers/" + a.customer);
  const method = customer.invoice_settings.default_payment_method;
  if (!method) return;
  await stripe(
    "payment_intents",
    {
      amount: String(a.amount),
      currency: "usd",
      customer: a.customer,
      payment_method: method,
      confirm: "true",
      off_session: "true",
      "metadata[loop_center]": "recharge",
      "metadata[firm]": firm,
    },
    "cc-recharge-" + ref,
  );
}
