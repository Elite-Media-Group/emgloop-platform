import type { Item } from "./domain";
export function usPhone(input: string) {
  if (!/^\+?[\d ().-]+$/.test(input.trim())) return "";
  const n = input.replace(/\D/g, "").replace(/^1/, "");
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(n) ? "+1" + n : "";
}
export function destination(
  row: Item | undefined,
  agent: string,
  revision: number,
  approved: string,
  from: string,
) {
  if (
    !row ||
    row.active ||
    row.archived ||
    row.dnc ||
    row.revision !== revision ||
    (row.owner && row.owner !== agent)
  )
    return "";
  const to = usPhone(row.phone);
  return to && to === approved && to !== from ? to : "";
}
export function agentFirst(from: string, to: string, slot: number) {
  if (
    !from ||
    !to ||
    usPhone(from) !== from ||
    usPhone(to) !== to ||
    to === from ||
    ![0, 1].includes(slot)
  )
    throw Error("Invalid route");
  return new URLSearchParams({
    From: from,
    To: "client:loop_pilot_" + (slot + 1),
    Timeout: "18",
    Twiml:
      '<Response><Dial callerId="' +
      from +
      '" timeout="30" timeLimit="1800"><Number>' +
      to +
      "</Number></Dial></Response>",
  });
}
