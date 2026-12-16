import { type Desk, type Item, stages } from "../domain";
export function practice(): Desk {
  const date = new Date(),
    iso = (hours: number) =>
      new Date(date.getTime() + 3600000 * hours).toISOString();
  const names = [
    "Morgan Reed",
    "Alex Rivera",
    "Jamie Brooks",
    "Jordan Park",
    "Taylor Chen",
    "Casey Blair",
    "Avery James",
    "Cameron Moss",
    "Emerson Fox",
    "Dakota Davis",
    "Reese Ford",
    "Devin Lane",
    "Sage Cole",
    "Ellis Diaz",
    "Parker Bell",
    "Drew Miles",
    "Hayden Wells",
    "Rowan Hall",
  ];
  const members = ["Sam Ellis", "Dana Lane", "Alex Boyd"].map((name, i) => ({
    id: "u" + i,
    name,
    role: i ? "Agent" : "Manager",
    presence: i === 2 ? "Away" : "Available",
    active: true,
    joined: true,
  }));
  const items = names.map((name, i): Item => ({
    id: "r" + i,
    revision: 1,
    name,
    phone: "(202) 555-01" + (10 + i),
    email: name.replace(" ", ".").toLowerCase() + "@example.com",
    owner: i % 5 === 0 ? "" : "u" + (i % 3),
    stage: stages[[0, 1, 2, 3, 1, 0, 2, 1, 4, 5, 0, 3, 2, 6, 5, 1, 4, 5][i]!]!,
    source: ["Website", "Referral", "Search", "Direct"][i % 4]!,
    value: (i % 3) * 750 + 500,
    created: iso(-i * 15 - 0.5),
    updated: iso(-i * 1.5 - 0.2),
    answers: {},
    tasks:
      i < 5
        ? [
            {
              id: "t" + i,
              title: [
                "Review initial request",
                "Confirm availability",
                "Review intake notes",
                "Consultation",
                "Confirm documents",
              ][i]!,
              at: iso([-1, 0.5, 2, 4, 23][i]!),
              kind: i === 3 ? "Appointment" : "Callback",
              done: false,
            },
          ]
        : [],
    dnc: false,
  }));
  const events = Array.from({ length: 34 }, (_, i) => ({
    id: "e" + i,
    item: "r" + ((i % 12) + 6),
    actor: "u" + (i % 3),
    at: iso(
      -[
        1, 2, 4, 5, 6, 9, 12, 15, 16, 18, 20, 21, 23, 25, 26, 28, 30, 33, 38,
        40, 45, 49, 53, 65, 67, 69, 78, 85, 91, 95, 110, 120, 125, 140,
      ][i]!,
    ),
    kind: "Call logged",
    detail: {
      direction: i % 3 ? "Inbound" : "Outbound",
      seconds: 120 + i * 27,
      outcome: i % 4 ? "Spoke with contact" : "Voicemail",
      note: "Practice interaction. No real call was made.",
    },
  }));
  return {
    me: "u0",
    firm: {
      id: "practice",
      name: "Harbor Legal",
      vertical: "SSDI law",
      seats: 5,
      plan: "Enterprise",
      trial: null,
      status: "Active",
      settings: { follow: 24 },
      revision: 1,
    },
    members,
    events,
    items,
    practice: true,
    period: date.toISOString().slice(0, 7),
  };
}
