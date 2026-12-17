import { createHmac, randomUUID } from "node:crypto";
type Principal = { id: string; firm: string; role: string };
const encoded = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
// Only explicitly enrolled seats in the internal pilot may register.
// The dedicated TwiML app must reject outgoing calls. Never use a general dialer app.
export function voiceAccess(
  user: Principal | null,
  env: NodeJS.ProcessEnv,
  now: number,
) {
  if (
    !user ||
    !["Manager", "Agent"].includes(user.role) ||
    !user.firm ||
    user.firm !== env.LOOP_CENTER_VOICE_PILOT_FIRM
  )
    return null;
  const slot =
    env.LOOP_CENTER_VOICE_PILOT_MEMBERS?.split(",")
      .map((s) => s.trim())
      .indexOf(user.id) ?? -1;
  if (slot < 0 || slot > 1) return null;
  const account = env.LOOP_CENTER_TWILIO_ACCOUNT_SID,
    key = env.LOOP_CENTER_TWILIO_KEY_SID,
    secret = env.LOOP_CENTER_TWILIO_KEY_SECRET,
    app = env.LOOP_CENTER_TWILIO_REJECT_APP_SID;
  if (
    !account ||
    !/^AC[0-9a-f]{32}$/i.test(account) ||
    !key ||
    !/^SK[0-9a-f]{32}$/i.test(key) ||
    !app ||
    !/^AP[0-9a-f]{32}$/i.test(app) ||
    !secret ||
    env.LOOP_CENTER_VOICE_PILOT !== "enabled"
  )
    return null;
  const identity = "loop_pilot_" + (slot + 1);
  const payload = {
    jti: key + "-" + randomUUID(),
    iss: key,
    sub: account,
    iat: now,
    exp: now + 300,
    grants: {
      identity,
      voice: { incoming: { allow: true }, outgoing: { application_sid: app } },
    },
  };
  const body =
    encoded({ typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" }) +
    "." +
    encoded(payload);
  return (
    body + "." + createHmac("sha256", secret).update(body).digest("base64url")
  );
}
