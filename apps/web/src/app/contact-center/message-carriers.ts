import "server-only";
import {
  address,
  delivery,
  type MessageInput,
  type Channel,
} from "./message-policy";
import { inventory } from "./source-lookup";
import { mediaSubject } from "./mms-photo";
const env = process.env;
const api = "https://api.resend.com/emails";
function twilio() {
  return (
    "https://api.twilio.com/2010-04-01/Accounts/" +
    env.LOOP_CENTER_TWILIO_ACCOUNT_SID +
    "/Messages"
  );
}
function authorization(channel: Channel) {
  return channel === "email"
    ? "Bearer " + env.RESEND_API_KEY
    : "Basic " +
        Buffer.from(
          env.LOOP_CENTER_TWILIO_KEY_SID +
            ":" +
            env.LOOP_CENTER_TWILIO_KEY_SECRET,
        ).toString("base64");
}
export function ready(channel: Channel, firm: string) {
  return !!(
    firm === env.LOOP_CENTER_VOICE_PILOT_FIRM &&
    env.LOOP_CENTER_VOICE_PILOT === "enabled" &&
    (channel === "sms"
      ? inventory(firm)[0] &&
        env.LOOP_CENTER_TWILIO_ACCOUNT_SID &&
        env.LOOP_CENTER_TWILIO_KEY_SID &&
        env.LOOP_CENTER_TWILIO_KEY_SECRET
      : env.RESEND_API_KEY && env.LOOP_EMAIL_FROM && env.LOOP_EMAIL_REPLY_TO)
  );
}
async function get(channel: Channel, url: string) {
  const r = await fetch(url, {
    headers: { Authorization: authorization(channel) },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(4500),
  });
  if (!r.ok) throw Error("provider");
  return r.json();
}
export async function dispatch(
  m: MessageInput,
  firm: string,
  reply: string | null,
) {
  const sms = m.channel === "sms";
  const endpoint = sms ? twilio() + ".json" : api;
  const headers: Record<string, string> = {
    Authorization: authorization(m.channel),
  };
  if (!sms) {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] = "contact-" + m.id;
  }
  const body = sms
    ? new URLSearchParams({
        To: m.destination,
        From: inventory(firm)[0]!,
        Body: "EMG Loop test · " + m.body.trim() + "\nReply STOP to opt out.",
      })
    : JSON.stringify({
        from: env.LOOP_EMAIL_FROM,
        to: [m.destination],
        subject: m.subject.trim(),
        text: m.body.trim(),
        reply_to: reply || env.LOOP_EMAIL_REPLY_TO,
      });
  const r = await fetch(endpoint, {
    method: "POST",
    body,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8500),
  });
  if (!r.ok)
    return {
      state: r.status >= 500 || r.status === 408 ? "Unconfirmed" : "Failed",
      key: null,
    };
  const data = await r.json();
  const key = sms ? data.sid : data.id;
  if (typeof key !== "string" || !/^[a-zA-Z0-9-]{10,80}$/.test(key))
    throw Error("Missing id");
  return { state: delivery(data.status), key };
}
export async function checkStatus(channel: Channel, key: string) {
  const data = await get(
    channel,
    channel === "sms"
      ? twilio() + "/" + encodeURIComponent(key) + ".json"
      : api + "/" + encodeURIComponent(key),
  );
  if ((data.sid || data.id) !== key) throw Error("id mismatch");
  const state = delivery(channel === "sms" ? data.status : data.last_event);
  if (channel === "sms" && state === "Failed") {
    const code = String(data.error_code ?? "");
    return /^\d{4,6}$/.test(code)
      ? "Failed · Twilio " + code
      : "Failed · No carrier code";
  }
  return state;
}
type Reply = { key: string; body: string; subject: string; at: string };
export async function replies(
  channel: Channel,
  firm: string,
  to: string,
  inbox: string | null,
  since: number,
  imported = new Set<string>(),
) {
  const result: Reply[] = [];
  if (channel === "sms") {
    const from = inventory(firm)[0]!;
    const page = await get(
      "sms",
      twilio() +
        ".json?" +
        new URLSearchParams({ To: from, From: to, PageSize: "50" }),
    );
    for (const x of page.messages) {
      if (
        x.to !== from ||
        x.from !== to ||
        x.direction !== "inbound" ||
        !x.sid ||
        !(Date.parse(x.date_created) >= since)
      )
        continue;
      result.push({
        key: x.sid,
        body: String(x.body || (mediaSubject(x.num_media) ? "[MMS attachment pending secure import]" : "[Empty text message]")).slice(0, 6000),
        at: new Date(x.date_created).toISOString(),
        subject: mediaSubject(x.num_media),
      });
    }
  } else if (inbox && address("email", inbox) === inbox) {
    const query = new URLSearchParams({
      to: inbox, limit: "100", start_date: new Date(since).toISOString(),
    });
    const page = await get("email", api + "/receiving?" + query);
    const sender = (raw: string) => address("email",
      String(raw).match(/<([^<>]+)>$/)?.[1] || raw);
    const matches = (msg: { to: string[]; from: string }) =>
      Array.isArray(msg.to) &&
      msg.to.some(x => address("email", x) === inbox) &&
      sender(msg.from) === to;
    let remaining = 3;
    for (const x of page.data) {
      if (!remaining) break;
      if (!x.id || imported.has(x.id) || !(Date.parse(x.created_at) >= since) ||
          !matches(x)) continue;
      remaining--;
      const mail = await get(
        "email",
        api + "/receiving/" + encodeURIComponent(x.id),
      );
      if (mail.id !== x.id || !matches(mail)) continue;
      imported.add(x.id);
      result.push({
        key: x.id,
        body: String(
          mail.text || "[No plain text. Review original email.]",
        ).slice(0, 6000),
        subject: String(mail.subject || "").slice(0, 140),
        at: new Date(x.created_at).toISOString(),
      });
    }
  }
  return result;
}

