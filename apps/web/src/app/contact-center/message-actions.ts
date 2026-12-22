"use server";
import { prisma } from "@emgloop/database";
import { identity, type DB } from "./server";
import { randomUUID } from "node:crypto";
import {
  allowed,
  validate,
  address,
  stopWord,
  type Channel,
  type MessageInput,
  type MessageRow,
} from "./message-policy";
import { ready, dispatch, checkStatus, replies } from "./message-carriers";
import type { Item } from "./domain";
class Notice extends Error {}
function guard(x: unknown, s: string): asserts x {
  if (!x) throw new Notice(s);
}
function failure(e: unknown) {
  return e instanceof Notice
    ? e.message
    : "Could not confirm. Refresh history before retrying.";
}
async function access(db: DB, item: string, lock = false) {
  const u = await identity(db);
  guard(
    u && ["Manager", "Agent"].includes(u.role),
    "Sign in with a manager or agent account.",
  );
  if (lock)
    await db.$queryRaw`SELECT id FROM loop_center.firms WHERE id=${u.firm} FOR UPDATE`;
  const [row] = await db.$queryRaw<
    {
      data: Item;
      sms: string | null;
      email: string | null;
      inbound_email: string | null;
    }[]
  >`SELECT r.data,p.sms,p.email,p.inbound_email FROM loop_center.records r LEFT JOIN loop_center.messaging_pilot p ON p.firm=r.firm WHERE r.firm=${u.firm} AND r.id=${item} AND (${u.role === "Manager"} OR r.owner=${u.id} OR r.owner IS NULL)`;
  guard(
    row && !row.data.archived,
    "Contact unavailable. Check assignment and refresh.",
  );
  return { u, row };
}
async function blocked(db: DB, firm: string, c: Channel, to: string) {
  const [x] = await db.$queryRaw<
    { id: string }[]
  >`SELECT id::text FROM loop_center.messages WHERE firm=${firm} AND channel=${c} AND destination=${to} AND state='Opted out' LIMIT 1`;
  return !!x;
}
export async function messageHistory(item: string) {
  try {
    const { u, row } = await access(prisma, item);
    const rows = await prisma.$queryRaw<
      MessageRow[]
    >`SELECT id::text,channel,body,subject,direction,state,to_char(created AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM loop_center.messages WHERE firm=${u.firm} AND item=${item} AND (state<>'Draft' OR actor=${u.id}) ORDER BY created DESC LIMIT 60`;
    async function reason(c: Channel) {
      const to = address(c, c === "sms" ? row.data.phone : row.data.email);
      if (row.data.dnc) return "Do not contact";
      if (!row.data.owner) return "Claim or assign this contact first";
      if (!to)
        return (
          "Save a valid " +
          (c === "sms" ? "US phone number" : "email") +
          " first"
        );
      if (!ready(c, u.firm) || row[c] !== to)
        return "Only approved pilot destinations can receive messages";
      if (await blocked(prisma, u.firm, c, to)) return "Recipient opted out";
      return "";
    }
    return {
      rows,
      sms: await reason("sms"),
      email: await reason("email"),
      inbox: !!row.inbound_email,
      error: "",
    };
  } catch (e) {
    return {
      rows: [] as MessageRow[],
      sms: "Unavailable",
      email: "Unavailable",
      inbox: false,
      error: failure(e),
    };
  }
}
export async function saveMessage(
  item: string,
  m: MessageInput,
  send: boolean,
) {
  try {
    const validation = validate(m);
    guard(!validation, validation);
    const { u, row } = await prisma.$transaction(async (db) => {
      const { u, row } = await access(db, item, true);
      const to = address(
        m.channel,
        m.channel === "sms" ? row.data.phone : row.data.email,
      );
      guard(
        !row.data.dnc && row.data.owner && to && to === m.destination,
        "Claim the contact and check the saved recipient and contact restrictions.",
      );
      guard(
        !(await blocked(db, u.firm, m.channel, to)),
        "Recipient opted out.",
      );
      if (send) {
        guard(
          ready(m.channel, u.firm) && allowed(m, to, row[m.channel]),
          "Check consent and pilot recipient eligibility.",
        );
        const [dup] = await db.$queryRaw<
          { id: string }[]
        >`SELECT id::text FROM loop_center.messages WHERE firm=${u.firm} AND channel=${m.channel} AND destination=${to} AND direction='out' AND state<>'Draft' AND (created>now()-interval '30 seconds' OR (body=${m.body} AND state IN ('Unconfirmed','Submitting'))) LIMIT 1`;
        guard(
          !dup,
          "Recent or unconfirmed message. Check history before sending again.",
        );
      }
      const state = send ? "Submitting" : "Draft";
      const n =
        await db.$executeRaw`INSERT INTO loop_center.messages(id,firm,item,actor,channel,direction,destination,subject,body,state,consented) VALUES(${m.id}::uuid,${u.firm},${item},${u.id},${m.channel},'out',${to},${m.subject},${m.body},${state},CASE WHEN ${!!send} THEN now() ELSE NULL END) ON CONFLICT(id) DO UPDATE SET subject=excluded.subject,body=excluded.body,state=excluded.state,updated=now(),created=now(),consented=excluded.consented WHERE messages.state='Draft' AND messages.actor=excluded.actor AND messages.item=excluded.item AND messages.firm=excluded.firm AND messages.channel=excluded.channel AND messages.destination=excluded.destination`;
      guard(
        n,
        "Already submitted or recipient changed. Refresh the conversation.",
      );
      return { u, row };
    });
    if (!send)
      return {
        ok: true,
        message: "Draft saved to this contact. Nothing sent.",
      };
    const result = await dispatch(m, u.firm, row.inbound_email).catch(() => ({
      state: "Unconfirmed",
      key: null,
    }));
    await prisma.$transaction(async (db) => {
      await db.$executeRaw`UPDATE loop_center.messages SET provider_id=${result.key},state=${result.state},updated=now() WHERE id=${m.id}::uuid AND firm=${u.firm}`;
      await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,item,kind,detail) VALUES(${u.firm},${u.id},${item},'Message submitted',${JSON.stringify({ title: m.channel.toUpperCase() + " · " + result.state })}::jsonb)`;
    });
    return {
      ok: true,
      message:
        result.state === "Unconfirmed"
          ? "Delivery unconfirmed. Check with the provider before retrying."
          : result.state === "Failed"
            ? "Provider rejected the message. Review sender setup."
            : "Provider status · " + result.state,
    };
  } catch (e) {
    return { ok: false, message: failure(e) };
  }
}
export async function syncMessages(item: string, channel: Channel) {
  try {
    guard(channel === "sms" || channel === "email", "Select a channel.");
    const { u, row } = await access(prisma, item);
    const to = address(
      channel,
      channel === "sms" ? row.data.phone : row.data.email,
    );
    guard(
      ready(channel, u.firm) && to && to === row[channel],
      "Only approved pilot contacts can sync.",
    );
    const sent = await prisma.$queryRaw<
      { provider_id: string; created: Date; state: string; item: string }[]
    >`SELECT provider_id,created,state,item FROM loop_center.messages WHERE firm=${u.firm} AND channel=${channel} AND destination=${to} AND direction='out' AND provider_id IS NOT NULL ORDER BY created DESC`;
    guard(
      sent.length && sent.every((x) => x.item === item),
      "Sync requires a provider message and one matching contact.",
    );
    let updated = 0,
      received = 0,
      errors = 0;
    for (const x of sent
      .filter((x) => x.state !== "Delivered" &&
        !x.state.startsWith("Failed ·") &&
        (x.state !== "Failed" || channel === "sms"))
      .slice(0, 3)) {
      try {
        const state = await checkStatus(channel, x.provider_id);
        if (state !== x.state)
          updated +=
            await prisma.$executeRaw`UPDATE loop_center.messages SET state=${state},updated=now() WHERE firm=${u.firm} AND channel=${channel} AND provider_id=${x.provider_id} AND state=${x.state}`;
      } catch {
        errors++;
      }
    }
    const imported = channel === "email" && row.inbound_email
      ? await prisma.$queryRaw<{provider_id: string}[]>`SELECT provider_id FROM loop_center.messages WHERE firm=${u.firm} AND item=${item} AND channel='email' AND direction='in' AND provider_id IS NOT NULL`
      : [];
    const incoming = await replies(
      channel,
      u.firm,
      to,
      row.inbound_email,
      sent[sent.length - 1]!.created.getTime(),
      new Set(imported.map(x => x.provider_id)),
    ).catch(() => {
      errors++;
      return [];
    });
    for (const r of incoming) {
      const state = stopWord(r.body) ? "Opted out" : "Received";
      // Backfill metadata only on a previously imported, exact inbound pilot
      // message. Captions and consent records remain untouched.
      if(channel==="sms"&&r.subject.startsWith("MMS · "))
        await prisma.$executeRaw`UPDATE loop_center.messages SET subject=${r.subject},updated=now()
          WHERE firm=${u.firm} AND item=${item} AND channel='sms' AND direction='in'
          AND destination=${to} AND provider_id=${r.key} AND subject=''`;
      received +=
        await prisma.$executeRaw`INSERT INTO loop_center.messages(id,firm,item,actor,channel,direction,destination,subject,body,state,provider_id,created) VALUES(${randomUUID()}::uuid,${u.firm},${item},${u.id},${channel},'in',${to},${r.subject},${r.body},${state},${r.key},${r.at}::timestamptz) ON CONFLICT DO NOTHING`;
    }
    return (
      updated +
      " status changes · " +
      received +
      " new replies" +
      (errors
        ? " · Some provider checks failed. Confirm account permissions."
        : "")
    );
  } catch (e) {
    return failure(e);
  }
}

