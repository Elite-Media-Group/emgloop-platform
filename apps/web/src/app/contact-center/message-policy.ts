import { usPhone } from "./outbound";
export type Channel = "sms" | "email";
export type MessageInput = {
  channel: Channel;
  body: string;
  subject: string;
  id: string;
  destination: string;
  confirmed: boolean;
};
export type MessageRow = {
  id: string;
  channel: Channel;
  body: string;
  subject: string;
  direction: string;
  state: string;
  at: string;
};
export function address(channel: Channel, raw: string) {
  if (typeof raw !== "string") return "";
  if (channel === "sms") return usPhone(raw);
  const x = raw.trim().toLowerCase();
  return x.length <= 190 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(x)
    ? x
    : "";
}
export function stopWord(s: string) {
  return /^(?:stop|stopall|unsubscribe|cancel|end|quit|revoke|opt\s*out)[.!\s]*$/i.test(
    s.trim(),
  );
}
export function validate(m: MessageInput) {
  if (
    !m ||
    !["email", "sms"].includes(m.channel) ||
    typeof m.body !== "string" ||
    typeof m.subject !== "string" ||
    typeof m.id !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(m.id)
  )
    return "Invalid message.";
  if (
    !m.body.trim() ||
    m.body.length > (m.channel === "sms" ? 800 : 6000) ||
    m.subject.length > 140 ||
    /[\r\n\0]/.test(m.subject) ||
    m.body.includes("\0") ||
    (m.channel === "email" && !m.subject.trim())
  )
    return "Check message length and email subject.";
  if (
    /\b\d{3}[- ]?\d{2}[- ]?\d{4}\b|\b(?:ssn|social security number|password|bank account|credit card)\b|http:\/\//i.test(
      m.subject + " " + m.body,
    )
  )
    return "Remove sensitive details or insecure URLs. Use a secure HTTPS link.";
  return "";
}
export function allowed(
  m: MessageInput,
  saved: string,
  approved: string | null,
) {
  const to = address(m.channel, saved);
  return (
    !!to &&
    to === m.destination &&
    to === approved &&
    m.confirmed === true &&
    !validate(m)
  );
}
export function delivery(status: string) {
  switch (status) {
    case "delivered":
    case "opened":
    case "clicked":
      return "Delivered";
    case "sent":
      return "Sent";
    case "bounced":
    case "failed":
    case "undelivered":
    case "canceled":
    case "suppressed":
    case "complained":
      return "Failed";
    case "delivery_delayed":
      return "Delayed";
    default:
      return "Accepted";
  }
}
