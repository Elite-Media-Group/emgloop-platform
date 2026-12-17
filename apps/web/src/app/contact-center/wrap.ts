import { extra } from "./screening";
import { requestedDocuments } from "./request-checklist";
import {
  check,
  transition,
  templates,
  number,
  val,
  level,
  type Desk,
  type Input,
} from "./domain";
export function wrap(
  d: Desk,
  p: Input,
  now: string,
  id: string,
  attribution?: import("./sources").Attribution,
) {
  const old = d.items.find((x) => x.id === p.id);
  check(!p.id || old, "Contact no longer available.");
  check(
    !old || old.revision === Number(p.rev),
    "This record changed. Review the latest details before saving.",
  );
  check(
    !old?.active && !old?.dnc,
    "Check the open timer or do-not-contact flag before logging.",
  );
  const initial = transition(
    d,
    {
      op: old ? "edit" : "new",
      id: p.id || "",
      rev: p.rev || "",
      name: p.name!,
      email: p.email!,
      phone: p.phone!,
      owner: old?.owner || d.me,
      source: old?.source || attribution?.source || "Inbound phone",
      value: String(old?.value ?? 0),
    },
    now,
    id,
  ).item;
  const questions = d.firm.settings.questions ?? templates[d.firm.vertical]!;
  check(
    p.template === JSON.stringify(questions),
    "Questions changed. Review before saving.",
  );
  for (const [i, q] of questions.entries())
    initial.answers[q] = val(p["q" + i] ?? "", 1000);
  const seconds = number(p.seconds, 86400);
  check(Number.isInteger(seconds), "Invalid duration.");
  if (p.outcome === "Callback requested" || p.outcome === "Appointment booked")
    check(Date.parse(p.at!) > Date.parse(now), "Choose a future time.");
  const result = transition(
    { ...d, items: [initial, ...d.items.filter((x) => x.id !== initial.id)] },
    {
      op: "call",
      id: initial.id,
      rev: String(initial.revision),
      minutes: String(Math.floor(seconds / 60)),
      direction: old && p.direction === "Outbound" ? "Outbound" : "Inbound",
      note: p.note!,
      outcome: p.outcome!,
      at: p.at!,
    },
    now,
    id,
  );
  requestedDocuments(result.item, p.requestedDocs, id);
  result.item.intakeState =
    p.reviewed === "yes" && questions.every((q) => !!initial.answers[q]?.trim())
      ? "Complete"
      : "Draft";
  if (p.priority === "yes") result.item.priorityReview = { at: now, by: d.me };
  if (d.firm.vertical === "SSDI law") {
    const answers: Record<string, string> = {};
    extra.forEach((q, i) => {
      const value = val(p["extra" + i] ?? "", 1000);
      if (value) answers[q] = value;
    });
    if (Object.keys(answers).length) {
      result.item.screening = { ...result.item.screening, ...answers };
      result.e.detail.screening = Object.entries(answers);
    }
  }
  result.item.revision = initial.revision;
  result.e.detail.seconds = seconds;
  result.e.detail.intake = questions.map((q) => [q, initial.answers[q] || ""]);
  if (attribution) result.e.detail.attribution = attribution;
  result.e.detail.session = val(p.session, 80, true);
  if (p.transcript) {
    check(
      p.consent === "yes" && level(d.firm, now) > 0,
      "Transcript needs consent and an eligible plan.",
    );
    result.e.detail.transcript = val(p.transcript, 24000);
  }
  return result;
}
