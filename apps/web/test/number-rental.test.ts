import test from "node:test";
import assert from "node:assert/strict";
import { practice } from "../src/app/contact-center/practice/data";
import {
  directory,
  updateDirectory,
  resolveRoute,
} from "../src/app/contact-center/sources";
import {
  monthly,
  mockNumbers,
  practiceRental,
  reserve,
  settle,
} from "../src/app/contact-center/rental";
import { parseRate } from "../src/app/contact-center/number-provider";
test("practice number can be assigned and unassigned without cancelling the rental", () => {
  const f = practice().firm;
  const did = mockNumbers("Local", "312")[0]!.did;
  const book = practiceRental(directory(f, true), did, "order", 1);
  assert.equal(monthly(book), 115);
  f.settings.directory = book;
  const args = {
    rev: String(f.revision),
    action: "assign",
    campaign: "SSDI",
    name: "Test",
    numbers: did,
  };
  f.settings.directory = updateDirectory(
    f,
    args,
    book.numbers,
    "source",
    2,
    true,
  );
  assert.equal(resolveRoute(f.settings.directory, did, 3)?.firm_code, "Test");
  const released = updateDirectory(
    f,
    { ...args, action: "release", did },
    book.numbers,
    "release",
    4,
    true,
  );
  assert.equal(resolveRoute(released, did, 5), undefined);
  assert.equal(monthly(released), 115);
  assert.equal(
    monthly(
      practiceRental(
        released,
        mockNumbers("TollFree", "")[0]!.did,
        "second",
        5,
      ),
    ),
    330,
  );
});
test("ambiguous orders block retries and stay outside usable inventory", () => {
  const q = mockNumbers("Local", "212")[0]!;
  const pending = reserve(directory(practice().firm), q, "id", "now");
  const review = settle(pending, "id");
  assert.equal(monthly(review), 0);
  assert(!review.numbers.includes(q.did));
  assert.throws(() => reserve(review, q, "other", "now"));
  assert.throws(() => settle(review, "id", "PN" + "a".repeat(32)));
});
test("carrier quote must be a supported USD rate", () => {
  const data = {
    price_unit: "USD",
    phone_number_prices: [{ number_type: "toll free", current_price: "2.15" }],
  };
  assert.equal(parseRate(data, "TollFree"), 215);
  assert.throws(() => parseRate(data, "Local"));
  assert.throws(() => parseRate({ ...data, price_unit: "EUR" }, "TollFree"));
});
