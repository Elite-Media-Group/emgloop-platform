import test from "node:test";
import assert from "node:assert/strict";
import { destination, agentFirst } from "../src/app/contact-center/outbound";
import type { Item } from "../src/app/contact-center/domain";
const from = "+12025550110",
  to = "+13125550155";
const row = {
  id: "contact",
  revision: 2,
  owner: "agent",
  phone: "(312) 555-0155",
} as Item;
test("pilot callback requires exact approval, ownership, revision and contact permission", () => {
  assert.equal(destination(row, "agent", 2, to, from), to);
  for (const x of [
    { dnc: true },
    { active: {} },
    { owner: "someone" },
    { revision: 3 },
    { phone: "+1 900 555 0155" },
    { phone: "<Number>" },
  ])
    assert.equal(
      destination({ ...row, ...x } as Item, "agent", 2, to, from),
      "",
    );
  assert.equal(destination(row, "agent", 2, "", from), "");
  assert.equal(destination(row, "agent", 2, to, to), "");
});
test("first leg reaches only the selected browser seat", () => {
  const p = agentFirst(from, to, 0);
  assert.equal(p.get("To"), "client:loop_pilot_1");
  assert(p.get("Twiml")?.includes("<Number>" + to + "</Number>"));
  assert.throws(() => agentFirst(from, to, 2));
  assert.throws(() => agentFirst(from, to + "<", 0));
});
