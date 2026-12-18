import "server-only";
import { voiceAccess } from "./voice-access";
type User = { id: string; role: string; firm: string };
export function inventory(firm: string) {
  return process.env.LOOP_CENTER_VOICE_PILOT === "enabled" &&
    firm === process.env.LOOP_CENTER_VOICE_PILOT_FIRM
    ? ["+14433028681"]
    : [];
}
export async function verifiedLeg(user: User | null, sid: string) {
  const env = process.env;
  if (
    !user ||
    !/^CA[\da-f]{32}$/i.test(sid) ||
    !voiceAccess(user, env, Math.floor(Date.now() / 1000))
  )
    return;
  const account = env.LOOP_CENTER_TWILIO_ACCOUNT_SID;
  const slot = env
    .LOOP_CENTER_VOICE_PILOT_MEMBERS!.split(",")
    .map((s) => s.trim())
    .indexOf(user.id);
  async function leg(key: string) {
    if (!/^CA[\da-f]{32}$/i.test(key)) return;
    const res = await fetch(
      "https://api.twilio.com/2010-04-01/Accounts/" +
        account +
        "/Calls/" +
        key +
        ".json",
      {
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
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!res.ok) return;
    const x = await res.json();
    if (x.account_sid === account && x.sid === key) return x;
  }
  try {
    const child = await leg(sid);
    if (
      child?.to !== "client:loop_pilot_" + (slot + 1) ||
      !child.parent_call_sid
    )
      return;
    const parent = await leg(child.parent_call_sid);
    if (parent?.direction !== "inbound" || typeof parent.to !== "string")
      return;
    const time = Date.parse(parent.date_created);
    if (Number.isFinite(time))
      return { did: parent.to as string, time, from: parent.from as string, parentSid: parent.sid as string };
  } catch {
    return;
  }
}
