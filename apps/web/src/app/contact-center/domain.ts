import { requestedDocuments } from "./request-checklist";
export const templates: Record<string, string[]> = {
  "SSDI law": [
    "What help is the caller requesting?",
    "Application or appeal stage",
    "Existing representation",
    "Notice date or deadline to review",
    "Preferred next step",
  ],
  "Personal injury": [
    "Incident date and location",
    "Existing representation",
    "Documents available",
    "Attorney review needed",
  ],
  "Home services": [
    "Service needed",
    "Property ZIP code",
    "Property type",
    "Desired service window",
  ],
  Insurance: [
    "Product requested",
    "Coverage start date",
    "State",
    "Preferred appointment window",
  ],
  Healthcare: [
    "Service requested",
    "Preferred location",
    "New or returning patient",
    "Scheduling preference",
  ],
  "Real estate": [
    "Buying or selling",
    "Preferred area",
    "Target timeframe",
    "Next step",
  ],
  "Professional services": [
    "Service of interest",
    "Business goal",
    "Timeline",
    "Decision maker",
  ],
  General: ["Reason for contact", "Timeline", "Next step"],
};
export const stages = [
  "New",
  "Contacted",
  "In review",
  "Qualified",
  "Booked",
  "Won",
  "Closed",
];
export const outcomes = [
  "Spoke with contact",
  "No answer",
  "Voicemail",
  "Callback requested",
  "Needs review",
  "Appointment booked",
  "Do not contact",
];
export const plans = ["Core", "Professional", "Enterprise"] as const;
export type Plan = (typeof plans)[number];
// Founding subscription list prices, independent of approved customer contracts.
export const packagePricing: Record<Plan, { monthly: number; includedSeats: number; extraSeat: number }> = {
  Core: { monthly: 199, includedSeats: 5, extraSeat: 49 },
  Professional: { monthly: 399, includedSeats: 10, extraSeat: 45 },
  Enterprise: { monthly: 599, includedSeats: 15, extraSeat: 39 },
};
export function planPrice(plan: Plan, seats: number) {
  const p = packagePricing[plan];
  return p.monthly + Math.max(0, seats - p.includedSeats) * p.extraSeat;
}
// Optional AI pricing catalog; live AI usage, enrollment and billing are not enabled here.
export const aiPackages = [
  { name: "Starter", monthly: 49, minutes: 1000 },
  { name: "Plus", monthly: 99, minutes: 2500 },
  { name: "Pro", monthly: 199, minutes: 5000 },
  { name: "Business", monthly: 399, minutes: 10000 },
  { name: "Enterprise", monthly: 749, minutes: 20000 },
] as const;
export const aiOverageRate = 0.055;
export function aiPackageQuote(name: (typeof aiPackages)[number]["name"], minutes: number) {
  const p = aiPackages.find((x) => x.name === name);
  if (!p || !Number.isSafeInteger(minutes) || minutes < 0) throw new Error("Choose an AI package and valid whole usage minutes.");
  return (p.monthly * 100 + Math.round(Math.max(0, minutes - p.minutes) * 5.5)) / 100;
}
export type Member = {
  id: string;
  name: string;
  role: string;
  presence: string;
  active: boolean;
  joined: boolean;
  enrolled?: boolean;
  email?: string;
};
export type Settings = {
  directory?: import("./sources").Directory;
  questions?: string[];
  follow?: number;
  brand?: string;
  limit?: number;
  overages?: boolean;
  timezone?: string;
};
export type Firm = {
  id: string;
  name: string;
  vertical: string;
  plan: Plan;
  seats: number;
  status: string;
  trial: string | null;
  settings: Settings;
  revision: number;
};
export type Item = {
  archived?: boolean;
  priorityReview?: { at: string; by: string; accepted?: string };
  intakeState?: "Draft" | "Complete";
  screening?: Record<string, string>;
  id: string;
  revision: number;
  name: string;
  phone: string;
  email: string;
  source: string;
  stage: string;
  owner: string;
  value: number;
  documents?: { id: string; name: string; received: boolean }[];
  answers: Record<string, string>;
  created: string;
  updated: string;
  dnc: boolean;
  crm?: string;
  active?: { at: string; by: string; direction: string };
  tasks: Task[];
};
export type Task = {
  id: string;
  at: string;
  title: string;
  done: boolean;
  kind: string;
};
export type Entry = {
  id: string;
  item: string | null;
  actor: string;
  kind: string;
  at: string;
  detail: {
    note?: string;
    outcome?: string;
    seconds?: number;
    session?: string;
    attribution?: import("./sources").Attribution;
    verifiedReferral?: string;
    arrivalAt?: string;
    intakeComplete?: boolean;
    intake?: string[][];
    screening?: string[][];
    transcript?: string;
    direction?: string;
    score?: number;
    from?: string;
    to?: string;
    call?: string;
    title?: string;
  };
};
export type Desk = {
  firm: Firm;
  me: string;
  members: Member[];
  items: Item[];
  events: Entry[];
  voicePilot?: boolean;
  inventory?: string[];
  practice?: boolean;
  usage?: Usage;
  period: string;
};
export type Input = Record<string, string>;
export type Usage = {
  revision: number;
  minutes: number;
  voice: number;
  grid: number;
  recording: number;
  transcription: number;
  assist: number;
  gb: number;
  cost: number;
  other: number;
  verified: boolean;
};
export const blankUsage: Usage = {
  revision: 0,
  minutes: 0,
  voice: 0,
  grid: 0,
  recording: 0,
  transcription: 0,
  assist: 0,
  gb: 0,
  cost: 0,
  other: 0,
  verified: false,
};
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Issue(msg);
}
export class Issue extends Error {}
export function val(x: unknown, n = 120, required = false) {
  check(
    typeof x === "string" &&
      x.trim().length <= n &&
      (!required || x.trim().length),
    "Check the required fields and text lengths.",
  );
  return x.trim();
}
export function number(x: unknown, max = 1e7) {
  check(
    typeof x === "string" &&
      x.trim() !== "" &&
      Number.isFinite(+x) &&
      +x >= 0 &&
      +x <= max,
    "Enter a valid nonnegative amount.",
  );
  return +x;
}
export function option(x: unknown, values: readonly string[]) {
  check(typeof x === "string" && values.includes(x), "Choose a listed option.");
  return x;
}
export function level(f: Firm, now: string) {
  return f.trial && f.trial > now ? 2 : plans.indexOf(f.plan);
}
export function estimate(f: Firm, u: Usage) {
  const index = plans.indexOf(f.plan),
    units = f.seats === 1 ? 0.2 : Math.max(5, f.seats) / 5;
  const base = planPrice(f.plan, f.seats);
  const allowed = {
    recording: 0,
    transcription: 0,
    assist: 0,
    gb: [25, 100, 250][index]! * units,
  };
  // Recording and optional AI are separately priced and not part of this
  // forecast until actual costs and authorized AI enrollment are available.
  const over = Math.max(0, u.gb - allowed.gb) * 1.5;
  const telecom = (u.grid + u.voice) * 1.3;
  const bill =
    base +
    telecom +
    (f.settings.overages ? Math.min(over, f.settings.limit ?? 0) : 0);
  const spend = u.grid + u.voice + u.cost + u.other;
  return {
    base,
    telecom,
    allowed,
    over,
    bill,
    spend,
    margin: (bill - spend) / bill,
  };
}
export function permitted(item: Item, m: Member) {
  return m.role !== "Agent" || !item.owner || item.owner === m.id;
}
export function transition(d: Desk, p: Input, now: string, id: string) {
  const me = d.members.find((m) => m.id === d.me && m.active);
  check(me && me.role !== "Observer", "Read-only access.");
  const manager = me.role === "Manager",
    tier = level(d.firm, now);
  const old = d.items.find((x) => x.id === p.id);
  const create = p.op === "new";
  check(
    create || (old && permitted(old, me) && old.revision === Number(p.rev)),
    "Record changed or unavailable. Refresh before trying again.",
  );
  const item: Item =
    old && !create
      ? structuredClone(old)
      : {
          id,
          name: "",
          email: "",
          phone: "",
          owner: me.id,
          stage: "New",
          source: "Direct",
          answers: {},
          tasks: [],
          dnc: false,
          value: 0,
          created: now,
          updated: now,
          revision: 0,
        };
  const e: Entry = {
    id,
    item: item.id,
    actor: me.id,
    at: now,
    kind: "",
    detail: {},
  };
  function task(title: string, at: string, kind: string) {
    check(!item.dnc, "Contact is marked do not contact.");
    check(
      Number.isFinite(Date.parse(at)) && Date.parse(at) > Date.parse(now),
      "Choose a future date and time.",
    );
    check(item.tasks.length < 250, "Task limit reached.");
    item.tasks.push({
      id,
      at: new Date(at).toISOString(),
      kind,
      title,
      done: false,
    });
  }
  check(
    !item.archived || p.op === "restore" || (manager && p.op === "qa"),
    "Ask a manager to restore this contact first.",
  );
  switch (p.op) {
    case "archive":
    case "restore":
      check(
        manager && !!item.archived === (p.op === "restore"),
        "Manager access required or contact changed.",
      );
      check(!item.active, "Finish the active session first.");
      check(
        p.op !== "archive" ||
          !item.priorityReview ||
          item.priorityReview.accepted,
        "Acknowledge the priority review first.",
      );
      item.archived = p.op === "archive";
      e.kind = item.archived ? "Contact removed" : "Contact restored";
      break;
    case "new":
    case "edit": {
      item.name = val(p.name, 100, true);
      item.email = val(p.email ?? "", 190).toLowerCase();
      item.phone = val(p.phone ?? "", 32);
      check(item.email || item.phone, "Enter a phone number or email.");
      check(
        !item.phone ||
          (/^[+()\d .-]+$/.test(item.phone) &&
            item.phone.replace(/\D/g, "").length >= 7),
        "Check phone number.",
      );
      check(
        !item.email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(item.email),
        "Check email.",
      );
      item.source = val(p.source ?? "Direct", 80, true);
      if (manager) item.value = number(p.value ?? String(item.value));
      const norm = (s: string) =>
        s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      check(
        !d.items.some(
          (x) =>
            x.id !== item.id &&
            ((item.phone && norm(x.phone) === norm(item.phone)) ||
              (item.email && item.email === x.email)),
        ),
        "A record already uses that phone or email. Check contacts or ask a manager to check the archive.",
      );
      const owner = p.owner ?? me.id;
      check(
        manager || owner === d.me,
        "Assign this record to yourself or ask a manager.",
      );
      check(
        !owner ||
          d.members.some(
            (x) =>
              x.active &&
              (x.joined || x.id === me.id) &&
              x.id === owner &&
              x.role !== "Observer",
          ),
        "Choose an activated team member.",
      );
      check(
        !item.active || owner === item.owner,
        "Finish the interaction before reassignment.",
      );
      item.owner = owner;
      e.kind = create ? "Contact created" : "Contact updated";
      break;
    }
    case "claim":
      check(!item.owner, "Already assigned.");
      item.owner = me.id;
      e.kind = "Claimed";
      break;
    case "stage":
      check(!item.dnc, "Contact is closed.");
      e.detail = { from: item.stage, to: option(p.stage, stages) };
      item.stage = p.stage!;
      e.kind = "Stage changed";
      break;
    case "document": {
      const docs = (item.documents ??= []);
      if (p.document) {
        const doc = docs.find((z) => z.id === p.document);
        check(doc, "Document unavailable.");
        doc.received = !doc.received;
        e.kind = doc.received ? "Document received" : "Document outstanding";
        e.detail.title = doc.name;
      } else {
        const name = val(p.title, 80, true);
        check(
          docs.length < 100 &&
            !docs.some((z) => z.name.toLowerCase() === name.toLowerCase()),
          "Check for duplicates or the 100 document limit.",
        );
        docs.push({ id, name, received: false });
        e.kind = "Document checklist added";
        e.detail.title = name;
      }
      break;
    }
    case "intake": {
      const qs = d.firm.settings.questions ?? templates[d.firm.vertical]!;
      check(
        p.template === JSON.stringify(qs),
        "Template changed. Refresh first.",
      );
      qs.forEach((q, i) => {
        item.answers[q] = val(p["q" + i] ?? "", 1000);
      });
      requestedDocuments(item, p.requestedDocs, id);
      const complete = qs.every((q) => !!item.answers[q]?.trim());
      check(
        complete || p.mode !== "complete",
        "Answer each question or save as a draft.",
      );
      item.intakeState = complete && p.mode !== "draft" ? "Complete" : "Draft";
      e.kind =
        item.intakeState === "Complete" ? "Intake saved" : "Intake draft saved";
      e.detail.intake = qs.map((q) => [q, item.answers[q] || ""]);
      break;
    }
    case "note":
      e.kind = "Note";
      e.detail.note = val(p.note, 4000, true);
      break;
    case "task": {
      const kind = option(p.kind, ["Callback", "Appointment", "Task"]);
      e.detail.title = val(p.title, 140, true);
      task(e.detail.title, p.at!, kind);
      e.kind = kind + " scheduled";
      if (kind === "Appointment") item.stage = "Booked";
      break;
    }
    case "acceptReview": {
      check(
        manager && item.priorityReview && !item.priorityReview.accepted,
        "Open manager review required.",
      );
      item.priorityReview.accepted = me.id;
      e.kind = "Priority review acknowledged";
      break;
    }
    case "done": {
      check(
        !!item.owner,
        "Claim or assign this contact before completing the task.",
      );
      const t = item.tasks.find((x) => x.id === p.task && !x.done);
      check(t, "Already completed.");
      t.done = true;
      e.kind = "Completed";
      e.detail.title = t.title;
      break;
    }
    case "start":
      check(
        !item.active && !d.items.some((x) => x.active?.by === me.id),
        "Finish the current interaction first.",
      );
      check(
        !item.dnc && (!item.owner || item.owner === me.id),
        "Only the assigned agent can start an interaction.",
      );
      item.owner = me.id;
      item.active = {
        by: me.id,
        at: now,
        direction: option(p.direction, ["Inbound", "Outbound"]),
      };
      e.kind = "Manual session started";
      break;
    case "cancel":
      check(
        item.active && (manager || item.active.by === me.id),
        "No active session.",
      );
      delete item.active;
      e.kind = "Session canceled";
      break;
    case "call": {
      check(
        !item.dnc &&
          (!item.active || item.active.by === me.id) &&
          (!item.owner || item.owner === me.id),
        "Only the assigned user can log this call.",
      );
      item.owner = me.id;
      const outcome = option(p.outcome, outcomes);
      const seconds = item.active
        ? Math.round((Date.parse(now) - Date.parse(item.active.at)) / 1000)
        : Math.round(number(p.minutes, 1440) * 60);
      e.detail = {
        seconds,
        direction:
          item.active?.direction ??
          option(p.direction, ["Inbound", "Outbound"]),
        outcome,
        note: val(p.note ?? "", 4000),
      };
      delete item.active;
      e.kind = "Call logged";
      if (outcome === "Do not contact") {
        item.dnc = true;
        item.stage = "Closed";
        item.tasks.forEach((t) => (t.done = true));
      } else if (outcome === "Needs review") item.stage = "In review";
      else if (
        outcome === "Appointment booked" ||
        outcome === "Callback requested"
      ) {
        task(
          outcome,
          p.at!,
          outcome === "Appointment booked" ? "Appointment" : "Callback",
        );
        if (outcome === "Appointment booked") item.stage = "Booked";
      } else if (["No answer", "Voicemail"].includes(outcome)) {
        if (
          tier > 0 &&
          d.firm.settings.follow &&
          !item.tasks.some((t) => !t.done && t.kind === "Callback")
        )
          task(
            "Follow up after " + outcome.toLowerCase(),
            new Date(
              Date.parse(now) + d.firm.settings.follow * 3600000,
            ).toISOString(),
            "Callback",
          );
      } else if (item.stage === "New") item.stage = "Contacted";
      break;
    }
    case "qa":
      check(
        manager &&
          tier === 2 &&
          d.events.some(
            (x) =>
              x.id === p.call && x.item === item.id && x.kind === "Call logged",
          ),
        "Enterprise manager access required.",
      );
      e.kind = "Quality review";
      e.detail = {
        score: number(p.score, 100),
        note: val(p.note, 1000, true),
        call: p.call,
      };
      break;
    default:
      throw new Issue("Unsupported action.");
  }
  item.updated = now;
  item.revision++;
  return { item, e };
}

export function usagePosting(
  f: Firm,
  u: Usage,
  posted: number,
  before: number,
  threshold: number,
) {
  const est = estimate(f, u);
  const delta = posted - Math.round((est.bill - est.base) * 100);
  return { delta, crossed: before >= threshold && before + delta < threshold };
}
