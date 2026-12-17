import { check } from "./domain";
import type { Directory } from "./sources";
export type Quote = { did: string; kind: "Local" | "TollFree"; cents: number };
export type Rental = Quote & {
  ordered: string;
  orderId: string;
  status: "Pending" | "Review" | "Active";
  sid?: string;
};
export function validSearch(kind: string, area: string) {
  return kind === "TollFree"
    ? area === ""
    : kind === "Local" &&
        /^[2-9]\d{2}$/.test(area) &&
        !/^8(00|33|44|55|66|77|88)$/.test(area);
}
export function mockNumbers(kind: Quote["kind"], area: string): Quote[] {
  if (!validSearch(kind, area)) return [];
  return Array.from({ length: 6 }, (_, i) => ({
    kind,
    did: "+1" + (area || "800") + "55501" + (80 + i),
    cents: kind === "Local" ? 115 : 215,
  }));
}
export function reserve(
  book: Directory,
  q: Quote,
  id: string,
  ordered: string,
) {
  check(
    /^\+1[2-9]\d{9}$/.test(q.did) &&
      Number.isSafeInteger(q.cents) &&
      q.cents > 0 &&
      q.cents <= 10000 &&
      (q.kind === "Local" || q.kind === "TollFree"),
    "Invalid quote.",
  );
  check(
    !book.numbers.includes(q.did) &&
      !book.rentals?.some((r) => r.did === q.did || r.orderId === id),
    "Already ordered. Check Phone Numbers.",
  );
  const pending: Rental = {
    kind: q.kind,
    cents: q.cents,
    did: q.did,
    orderId: id,
    ordered,
    status: "Pending",
  };
  return { ...book, rentals: [...(book.rentals || []), pending] };
}
export function settle(book: Directory, id: string, sid?: string): Directory {
  const order = book.rentals?.find((x) => x.orderId === id);
  check(order && order.status === "Pending", "Order is no longer pending.");
  const active = !!sid && /^PN[\da-f]{32}$/i.test(sid);
  return {
    ...book,
    numbers: active ? [...book.numbers, order.did] : book.numbers,
    rentals: book.rentals!.map((r) =>
      r === order
        ? {
            ...r,
            status: active ? "Active" : "Review",
            sid: active ? sid : undefined,
          }
        : r,
    ),
  };
}
export function practiceRental(
  book: Directory,
  did: string,
  id: string,
  now: number,
) {
  const kind = did.startsWith("+1800") ? "TollFree" : "Local";
  const quote = mockNumbers(kind, kind === "Local" ? did.slice(2, 5) : "").find(
    (x) => x.did === did,
  );
  check(quote, "Use a fictional number.");
  return settle(
    reserve(book, quote, id, new Date(now).toISOString()),
    id,
    "PN" + "0".repeat(32),
  );
}
export function monthly(book: Directory) {
  return (book.rentals || []).reduce(
    (a, r) => a + (r.status === "Active" ? r.cents : 0),
    0,
  );
}
