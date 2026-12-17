"use server";
import { createHmac, randomUUID } from "node:crypto";
import { prisma } from "@emgloop/database";
import { identity, type DB } from "./server";
import { directory } from "./sources";
import { reserve, settle, type Quote } from "./rental";
import { carrier } from "./number-provider";
import type { Firm } from "./domain";
const env = process.env;
async function manager(db: DB) {
  const u = await identity(db);
  if (
    !u ||
    u.role !== "Manager" ||
    u.firm !== env.LOOP_CENTER_VOICE_PILOT_FIRM ||
    env.LOOP_CENTER_VOICE_PILOT !== "enabled"
  )
    throw Error();
  return u;
}
function allowed(q: Quote) {
  return (
    env.LOOP_CENTER_NUMBER_ORDERS === "enabled" &&
    env.LOOP_CENTER_APPROVED_DID === q.did &&
    /^AP[\da-f]{32}$/i.test(env.LOOP_CENTER_PURCHASE_VOICE_APP_SID || "") &&
    Number(env.LOOP_CENTER_MAX_RENTAL_CENTS) >= q.cents
  );
}
function sign(u: { id: string; firm: string }, q: Quote, until: number) {
  return createHmac("sha256", env.LOOP_CENTER_TWILIO_KEY_SECRET!)
    .update(
      JSON.stringify(["did-v1", u.id, u.firm, q.did, q.cents, q.kind, until]),
    )
    .digest("hex");
}
export async function searchNumbers(kind: Quote["kind"], area: string) {
  try {
    const u = await manager(prisma),
      until = Date.now() + 300000;
    const rows = await carrier(env).search(kind, area);
    return rows.map((q) => ({
      ...q,
      until,
      token: allowed(q) ? sign(u, q, until) : "",
    }));
  } catch {
    return null;
  }
}
export async function orderNumber(
  q: Quote & { token: string; until: number },
  confirmation: string,
) {
  try {
    const u = await manager(prisma);
    if (
      !allowed(q) ||
      confirmation !== q.did ||
      !Number.isSafeInteger(q.until) ||
      q.until < Date.now() ||
      sign(u, q, q.until) !== q.token
    )
      return "Refresh the search and check purchase access.";
    const provider = carrier(env);
    if ((await provider.rate(q.kind)) !== q.cents)
      return "Price changed. Search again.";
    const id = randomUUID();
    async function save(phase: "reserve" | "finish", sid?: string) {
      await prisma.$transaction(async (db) => {
        const [f] = await db.$queryRaw<
          Firm[]
        >`SELECT id,vertical,settings FROM loop_center.firms WHERE id=${u.firm} AND status='Active' FOR UPDATE`;
        if (!f) throw Error();
        if (phase === "reserve") {
          const actor = await manager(db);
          if (
            actor.id !== u.id ||
            actor.firm !== u.firm ||
            Date.now() > q.until
          )
            throw Error();
        }
        const book = directory(f);
        const updated =
          phase === "reserve"
            ? reserve(book, q, id, new Date().toISOString())
            : settle(book, id, sid);
        await db.$executeRaw`UPDATE loop_center.firms SET settings=jsonb_set(settings,'{directory}',${JSON.stringify(updated)}::jsonb),revision=revision+1 WHERE id=${u.firm}`;
        await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,detail) VALUES(${u.firm},${u.id},'Number rental',${JSON.stringify({ id, phase, did: q.did, cents: q.cents, sid })}::jsonb)`;
      });
    }
    await save("reserve");
    let sid;
    try {
      sid = await provider.order(q, id);
    } catch {}
    await save("finish", sid);
    return sid ? "" : "Order requires review. Do not reorder. Contact EMG.";
  } catch {
    return "Check Phone Numbers and contact EMG before retrying. The order could not be verified.";
  }
}
