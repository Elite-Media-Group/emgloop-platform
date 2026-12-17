import test from "node:test";
import assert from "node:assert/strict";
import { practice } from "../src/app/contact-center/practice/data";
import { transition, templates } from "../src/app/contact-center/domain";
import { wrap } from "../src/app/contact-center/wrap";
const now = "2026-12-17T15:00:00Z";
test("active invite is not an assignee, values stay manager controlled", () => {
  const d = practice();
  d.members[2]!.joined = false;
  const p = {
    op: "edit",
    id: "r1",
    rev: "1",
    name: "Demo",
    phone: "2025550101",
    value: "99",
  };
  assert.throws(
    () => transition(d, { ...p, owner: "u2" }, now, "e"),
    /activated/,
  );
  d.me = "u1";
  assert.equal(transition(d, p, now, "e").item.value, d.items[1]!.value);
});
test("claim before completion and require a future task", () => {
  const d = practice();
  d.me = "u1";
  assert.throws(
    () =>
      transition(d, { op: "done", task: "t0", id: "r0", rev: "1" }, now, "e"),
    /Claim/,
  );
  assert.throws(
    () =>
      transition(
        d,
        {
          op: "task",
          id: "r1",
          rev: "1",
          title: "Call",
          at: now,
          kind: "Callback",
        },
        now,
        "e",
      ),
    /future/,
  );
});
test("blank form remains a draft and priority requires a manager", () => {
  const d = practice();
  d.me = "u1";
  const template = JSON.stringify(templates[d.firm.vertical]);
  const p = { op: "intake", template, id: "r1", rev: "1" };
  assert.throws(
    () => transition(d, { ...p, mode: "complete" }, now, "e"),
    /Answer/,
  );
  assert.equal(transition(d, p, now, "e").item.intakeState, "Draft");
  const result = wrap(
    d,
    {
      template,
      name: "Test",
      phone: "2025550197",
      session: "sample",
      seconds: "50",
      outcome: "Needs review",
      priority: "yes",
      extra0: "Self",
    },
    now,
    "case",
  );
  assert.equal(result.item.screening?.["Who is calling?"], "Self");
  assert.equal(result.item.intakeState, "Draft");
  d.items.push(result.item);
  const ack = {
    op: "acceptReview",
    id: "case",
    rev: String(result.item.revision),
  };
  assert.throws(() => transition(d, ack, now, "ack"));
  d.me = "u0";
  assert.equal(
    transition(d, ack, now, "ack").item.priorityReview?.accepted,
    "u0",
  );
});
