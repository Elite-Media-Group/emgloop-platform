import test from "node:test";
import assert from "node:assert/strict";
import { transition, type Desk } from "../src/app/contact-center/domain";
test("manager can remove and restore a manually entered contact without losing intake", () => {
  const d = {
    members: [{ active: true, id: "m", role: "Manager" }],
    me: "m",
    items: [],
    firm: { plan: "Core" },
  } as unknown as Desk;
  const now = new Date().toISOString();
  const { item } = transition(
    d,
    { op: "new", name: "Sample", phone: "2025550100" },
    now,
    "x",
  );
  item.answers.test = "yes";
  d.items = [item];
  const run = (op: string) =>
    transition(
      d,
      { id: "x", rev: String(d.items[0]!.revision), op },
      now,
      "event",
    ).item;
  d.members[0]!.role = "Agent";
  assert.throws(() => run("archive"));
  d.members[0]!.role = "Manager";
  d.items = [run("archive")];
  assert.equal(d.items[0]!.archived, true);
  assert.throws(() => run("claim"));
  assert.equal(run("restore").answers.test, "yes");
});
