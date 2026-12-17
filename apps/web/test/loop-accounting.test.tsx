import { test } from "node:test";
import assert from "node:assert/strict";
import {
  draft,
  invoiceBody,
  age,
  sum,
  matches,
  state,
  type Invoice,
  type Snapshot,
} from "../src/app/app/admin/accounting/model";
const b: Snapshot = {
  date: "2026-12-16",
  invoices: [],
  source: "fixture",
  customers: { "2": "Example" },
  items: { "1": "Service" },
};
const i: Invoice = {
  id: "",
  customer: "2",
  name: "Untrusted",
  num: "",
  date: "2026-12-14",
  due: "2026-12-29",
  total: 1,
  open: 1,
  lines: [
    {
      item: "1",
      name: "Example",
      qty: 3,
      rate: 2.25,
      description: "Consultation",
      amount: 9,
    },
  ],
};
test("recomputes amounts and customer from book", () => {
  const v = draft(i, b);
  assert.equal(v.total, 6.75);
  assert.equal(v.name, "Example");
  assert.ok(matches(v, draft(i, b)));
  const payload = invoiceBody(v, "test");
  assert.equal(payload.Line[0]?.Amount, 6.75);
  assert.equal("BillEmail" in payload, false);
});
test("rejects invalid invoices", () => {
  for (const changes of [
    { lines: [] },
    { customer: "3" },
    { date: "2026-02-31" },
    { due: "2026-11-01" },
    { lines: [{ ...i.lines[0]!, qty: -1 }] },
  ])
    assert.throws(() => draft({ ...i, ...changes }, b));
});
test("aging uses calendar days and closed balances stay closed", () => {
  assert.equal(age(i.due, "2026-12-30"), 1);
  assert.equal(state(i, i.due), "Open");
  assert.equal(state(i, "2026-12-30"), "Overdue");
  assert.equal(state({ ...i, open: 0 }, "2026-12-30"), "Closed");
  assert.equal(sum([1.1, -0.4, -0.7]), 0);
});
