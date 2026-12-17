"use server";
import { prisma } from "@emgloop/database";
import { identity } from "./server";
import { voiceAccess } from "./voice-access";
export async function registerTestPhone() {
  const user = await identity(prisma);
  return voiceAccess(user, process.env, Math.floor(Date.now() / 1000));
}
import { verifiedLeg } from "./source-lookup";
import { resolveRoute, type Directory } from "./sources";
export async function ringingSource(sid: string) {
  const user = await identity(prisma);
  if (!user) return null;
  const leg = await verifiedLeg(user, sid);
  if (!leg) return null;
  const [row] = await prisma.$queryRaw<
    { book: Directory | null }[]
  >`SELECT settings->'directory' book FROM loop_center.firms WHERE id=${user.firm}`;
  return row?.book ? (resolveRoute(row.book, leg.did, leg.time) ?? null) : null;
}
import { inventory } from "./source-lookup";
import { destination, agentFirst } from "./outbound";
import type { Item } from "./domain";
export async function startCallback(id: string, revision: number) {
  const env = process.env;
  try {
    const u = await identity(prisma);
    if (!u || !voiceAccess(u, env, Math.floor(Date.now() / 1000)))
      return { error: "Sign in with a pilot phone seat." };
    const from = inventory(u.firm)[0]!;
    const slot = env
      .LOOP_CENTER_VOICE_PILOT_MEMBERS!.split(",")
      .map((v) => v.trim())
      .indexOf(u.id);
    const target = await prisma.$transaction(async (db) => {
      await db.$queryRaw`SELECT id FROM loop_center.firms WHERE id=${u.firm} FOR UPDATE`;
      const [r] = await db.$queryRaw<
        { data: Item; approved: string; ready: boolean; recent: boolean }[]
      >`
SELECT r.data, f.settings->>'approvedCallback' AS approved, m.presence='Available' AS ready,
EXISTS(SELECT 1 FROM loop_center.events WHERE firm=f.id AND kind='Callback requested by agent' AND logged>now()-interval '45 seconds') as recent
FROM loop_center.records r JOIN loop_center.firms f ON f.id=r.firm JOIN loop_center.members m ON m.firm=f.id
WHERE r.id=${id} AND r.firm=${u.firm} AND m.id=${u.id} AND m.active AND f.status='Active' AND m.role IN ('Manager','Agent')`;
      if (!r?.ready)
        return { error: "Set yourself Available and refresh the contact." };
      const to = destination(r.data, u.id, revision, r.approved || "", from);
      if (!to)
        return {
          error:
            "Only an approved pilot cell can be called. Check contact ownership, do-not-contact and the saved number.",
        };
      if (r.recent)
        return {
          error:
            "A test call was just requested. Wait 45 seconds before trying again.",
        };
      await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,item) VALUES(${u.firm},${u.id},'Callback requested by agent',${id})`;
      return { to };
    });
    if (!target.to) return { error: target.error };
    const res = await fetch(
      "https://api.twilio.com/2010-04-01/Accounts/" +
        env.LOOP_CENTER_TWILIO_ACCOUNT_SID +
        "/Calls.json",
      {
        method: "POST",
        body: agentFirst(from, target.to, slot),
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(
              env.LOOP_CENTER_TWILIO_KEY_SID +
                ":" +
                env.LOOP_CENTER_TWILIO_KEY_SECRET,
            ).toString("base64"),
        },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(9000),
      },
    );
    if (!res.ok)
      return {
        error: "Carrier rejected the phone request. No connection confirmed.",
      };
    const result = await res.json();
    if (!/^CA[\da-f]{32}$/i.test(result.sid)) throw Error();
    return { sid: String(result.sid) };
  } catch {
    return {
      error:
        "Could not verify the call request. Check your phone before retrying.",
    };
  }
}
