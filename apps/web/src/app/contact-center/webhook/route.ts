import { createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@emgloop/database";
import { sandbox } from "../pay";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (!sandbox()) return new Response(null, { status: 404 });
  const raw = await req.text(),
    parts = (req.headers.get("stripe-signature") || "").split(",");
  const t = parts.find((x) => x.startsWith("t="))?.slice(2);
  if (!t || !/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300)
    return new Response(null, { status: 400 });
  const mac = createHmac("sha256", process.env.LOOP_CENTER_STRIPE_WEBHOOK!)
    .update(t + "." + raw)
    .digest();
  if (
    !parts.some(
      (x) =>
        /^v1=[a-f0-9]{64}$/.test(x) &&
        timingSafeEqual(mac, Buffer.from(x.slice(3), "hex")),
    )
  )
    return new Response(null, { status: 400 });
  const event = JSON.parse(raw),
    x = event.data.object;
  if (event.livemode !== false || typeof x.customer !== "string")
    return new Response(null, { status: 200 });
  const [a] = await prisma.$queryRaw<
    { firm: string }[]
  >`SELECT firm FROM loop_center.billing WHERE customer=${x.customer}`;
  if (!a) return new Response(null, { status: 200 });
  const checkout =
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded";
  if (
    checkout &&
    x.metadata?.firm === a.firm &&
    x.mode === "subscription" &&
    x.subscription &&
    x.payment_status === "paid"
  ) {
    await prisma.$executeRaw`UPDATE loop_center.billing SET subscription=${x.subscription} WHERE firm=${a.firm} AND subscription IS NULL`;
  }
  const fund =
    checkout &&
    x.metadata?.loop_center === "fund" &&
    x.metadata?.firm === a.firm &&
    x.payment_status === "paid" &&
    x.mode === "payment";
  const auto =
    event.type === "payment_intent.succeeded" &&
    x.metadata?.loop_center === "recharge" &&
    x.metadata?.firm === a.firm;
  const invoice =
    event.type === "invoice.paid" &&
    (x.subscription || x.parent?.subscription_details?.subscription);
  const amount = fund
    ? x.amount_total
    : auto
      ? x.amount_received
      : invoice
        ? x.amount_paid
        : 0;
  if (
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    x.currency === "usd" &&
    typeof x.id === "string"
  ) {
    await prisma.$executeRaw`INSERT INTO loop_center.ledger(ref,firm,kind,amount,delta) VALUES(${x.id},${a.firm},${fund ? "Funds added" : auto ? "Auto-recharge" : "Subscription"},${amount},${invoice ? 0 : amount}) ON CONFLICT DO NOTHING`;
  }
  return new Response(null, { status: 200 });
}
