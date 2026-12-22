import test from "node:test";
import assert from "node:assert/strict";
import { practice } from "../src/app/contact-center/practice/data";
import {
  transition,
  level,
  usagePosting,
  estimate,
  blankUsage,
  packagePricing,
  planPrice,
  aiPackages,
  aiPackageQuote,
} from "../src/app/contact-center/domain";
const now = "2026-12-16T12:00:00Z";
test("a stale second claim fails, and agents cannot access each other’s contact", () => {
  const d = practice(),
    p = { op: "claim", id: "r0", rev: "1" };
  d.me = "u1";
  d.items[0] = transition(d, p, now, "a").item;
  d.me = "u2";
  assert.throws(() => transition(d, p, now, "b"));
  assert.throws(() =>
    transition(d, { ...p, op: "note", note: "test", rev: "2" }, now, "c"),
  );
  d.me = "u0";
  assert.throws(() => transition(d, p, now, "d"));
});
test("do not contact blocks new timers and closes tasks", () => {
  const d = practice(),
    p = {
      op: "call",
      id: "r0",
      rev: "1",
      outcome: "Do not contact",
      minutes: "2",
      direction: "Inbound",
    };
  d.items[0] = transition(d, p, now, "a").item;
  assert.ok(d.items[0].tasks.every((x) => x.done));
  assert.throws(() => transition(d, { ...p, rev: "2", op: "start" }, now, "b"));
});
test("trial expires exactly on cutoff and base tier loses QA and automatic callbacks", () => {
  const d = practice();
  d.firm.plan = "Core";
  d.firm.trial = now;
  assert.equal(level(d.firm, "2026-12-15"), 2);
  assert.equal(level(d.firm, now), 0);
  const p = {
    op: "call",
    id: "r5",
    rev: "1",
    outcome: "No answer",
    minutes: "2",
    direction: "Outbound",
  };
  assert.equal(transition(d, p, now, "a").item.tasks.length, 0);
  assert.equal(transition(d, p, "2026-12-15", "a").item.tasks.length, 1);
  assert.throws(() =>
    transition(
      d,
      { ...p, id: "r6", op: "qa", call: "e0", score: "80", note: "Review" },
      now,
      "b",
    ),
  );
});
test("usage delta excludes base, caps overages, reverses corrections and only crosses once", () => {
  const f = practice().firm;
  f.settings = { overages: true, limit: 7 };
  const u = { ...blankUsage, grid: 5, voice: 15, gb: 400 };
  assert.equal(estimate(f, u).bill, 599 + 26 + 7);
  assert.deepEqual(usagePosting(f, u, 0, 5300, 2000), {
    delta: -3300,
    crossed: false,
  });
  assert.deepEqual(usagePosting(f, u, 0, 5299, 2000), {
    delta: -3300,
    crossed: true,
  });
  assert.deepEqual(usagePosting(f, u, 3300, 1999, 2000), {
    delta: 0,
    crossed: false,
  });
  assert.deepEqual(usagePosting(f, blankUsage, 3300, 1999, 2000), {
    delta: 3300,
    crossed: false,
  });
});
test("founding team packages and additional seats use the agreed list prices", () => {
  for (const [plan, monthly, included, extra] of [
    ["Core", 199, 5, 49],
    ["Professional", 399, 10, 45],
    ["Enterprise", 599, 15, 39],
  ] as const) {
    assert.deepEqual(packagePricing[plan], { monthly, includedSeats: included, extraSeat: extra });
    assert.equal(planPrice(plan, 1), monthly);
    assert.equal(planPrice(plan, included), monthly);
    assert.equal(planPrice(plan, included + 2), monthly + 2 * extra);
    const f = { ...practice().firm, plan, seats: included, settings: { overages: true, limit: 1000 } };
    const e = estimate(f, { ...blankUsage, grid: 5, voice: 15, recording: 50000, transcription: 50000, assist: 50000 });
    assert.equal(e.bill, monthly + 26);
    assert.equal(e.telecom, 26);
    assert.equal(e.over, 0);
  }
});
test("optional AI pricing is a separate quote with cent rounding", () => {
  assert.deepEqual(aiPackages.map((p) => [p.monthly, p.minutes]), [[49, 1000], [99, 2500], [199, 5000], [399, 10000], [749, 20000]]);
  for (const p of aiPackages) {
    assert.equal(aiPackageQuote(p.name, 0), p.monthly);
    assert.equal(aiPackageQuote(p.name, p.minutes), p.monthly);
    assert.equal(aiPackageQuote(p.name, p.minutes + 100), p.monthly + 5.5);
  }
  assert.equal(aiPackageQuote("Starter", 1001), 49.06);
  assert.throws(() => aiPackageQuote("Starter", -1));
});
test("observer cannot mutate and company duplicates match normalized numbers", () => {
  const d = practice();
  assert.throws(() =>
    transition(
      d,
      { op: "new", name: "Duplicate", phone: "+12025550110" },
      now,
      "a",
    ),
  );
  d.members[0]!.role = "Observer";
  assert.throws(() =>
    transition(d, { op: "new", name: "New", phone: "2025550199" }, now, "a"),
  );
});
