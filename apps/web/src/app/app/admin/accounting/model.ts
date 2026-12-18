export type Line = {
  name: string;
  item: string;
  qty: number;
  rate: number;
  amount: number;
  description: string;
};
export type CenterSource = {
  firm: string;
  period: string;
  revision: number;
  firmRevision: number;
};
export type Invoice = {
  id: string;
  customer: string;
  name: string;
  num: string;
  date: string;
  due: string;
  total: number;
  open: number;
  lines: Line[];
  center?: CenterSource;
  ach?: boolean;
};
export type ReportRow = {
  name: string;
  date: string;
  due: string;
  num: string;
  kind: string;
  amount: number;
};
export type InvoicePayment = { id: string; customer: string; invoice: string; date: string; amount: number };
type PaymentRow = { Id?: string; CustomerRef?: { value?: string }; TxnDate?: string; TotalAmt?: number; CurrencyRef?: { value?: string }; Line?: { Amount?: number; LinkedTxn?: { TxnId?: string; TxnType?: string }[] }[] };
// Store only unambiguous positive invoice allocations, never banking details.
export function invoicePayments(rows: PaymentRow[], invoices: Invoice[]): InvoicePayment[] {
  const valid = new Map(invoices.map(i => [i.id, i.customer]));
  const results: InvoicePayment[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const id = row.Id, customer = row.CustomerRef?.value, date = row.TxnDate;
    if (!id || seen.has(id) || !customer || !date || !validDay(date) ||
        typeof row.TotalAmt !== "number" || !Number.isFinite(row.TotalAmt) || row.TotalAmt <= 0 ||
        (row.CurrencyRef && row.CurrencyRef.value !== "USD")) continue;
    seen.add(id);
    const applied = new Map<string, number>();
    let ambiguous = false;
    for (const line of row.Line || []) {
      const links = line.LinkedTxn || [], amount = line.Amount;
      if (!links.length) continue;
      if (links.length !== 1 || links[0]?.TxnType !== "Invoice" ||
          !links[0].TxnId || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
        ambiguous = true; break;
      }
      const invoice = links[0].TxnId;
      applied.set(invoice, sum([applied.get(invoice) || 0, amount]));
    }
    if (ambiguous || sum([...applied.values()]) > Math.round(row.TotalAmt * 100) / 100) continue;
    for (const [invoice, amount] of applied)
      if (valid.get(invoice) === customer)
        results.push({ id, customer, invoice, date, amount });
  }
  return results.sort((a,b) => b.date.localeCompare(a.date));
}
export type Snapshot = {
  date: string;
  invoices: Invoice[];
  payments?: InvoicePayment[];
  source: string;
  customers: Record<string, string>;
  items: Record<string, string>;
};
export type Baseline = {
  date: string;
  adjustments: ReportRow[];
  bills: ReportRow[];
  income: number;
  net: number;
  fees: number;
  cost: number;
  expenses: number;
  ar: number;
  ap: number;
  assets: number;
  liabilities: number;
  equity: number;
  report: string;
};
export type Draft = {
  id: string;
  data: Invoice;
  status: string;
  remote: string | null;
};
export type View = {
  company: string;
  book: Snapshot;
  base: Baseline;
  drafts: Draft[];
  history: { action: string; day: string }[];
  configured: boolean;
  connected: boolean;
  today: string;
  revision: number;
  updated: string;
  realm: string;
};
export const sum = (xs: number[]) =>
  xs.reduce((s, n) => s + Math.round(n * 100), 0) / 100;
export const usd = (x: number) =>
  x.toLocaleString("en-US", { style: "currency", currency: "USD" });
export function age(due: string, day: string) {
  return Math.floor((Date.parse(day) - Date.parse(due)) / 86400000);
}
export const state = (r: Invoice, day: string) =>
  r.open <= 0
    ? "Closed"
    : r.due < day
      ? "Overdue"
      : r.open < r.total
        ? "Partial"
        : "Open";
export function validDay(x: string) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().slice(0, 10) === x
  );
}
export function draft(input: Invoice, book: Snapshot): Invoice {
  const { customer, date, due } = input;
  if (
    !Object.hasOwn(book.customers, customer) ||
    !validDay(date) ||
    !validDay(due) ||
    due < date ||
    !Array.isArray(input.lines) ||
    !input.lines.length ||
    input.lines.length > 50
  )
    throw Error("Invalid draft");
  const lines = input.lines.map(({ item, qty, rate, description }) => {
    if (
      !Object.hasOwn(book.items, item) ||
      !(qty > 0 && qty <= 1e6 && rate >= 0 && rate <= 1e7) ||
      !Number.isFinite(qty) ||
      !Number.isFinite(rate) ||
      typeof description !== "string" ||
      !description.trim() ||
      description.length > 900
    )
      throw Error("Invalid line");
    return {
      item,
      name: book.items[item]!,
      qty,
      rate,
      description: description.trim(),
      amount: Math.round((qty * rate + Number.EPSILON) * 100) / 100,
    };
  });
  const total = sum(lines.map((x) => x.amount));
  if (total <= 0 || total > 1e7) throw Error("Invalid total");
  return {
    customer,
    date,
    due,
    lines,
    total,
    open: total,
    name: book.customers[customer]!,
    num: "",
    id: "",
    ...(input.center ? { center: input.center } : {}),
    ...(input.ach === true ? { ach: true } : {}),
  };
}
export function matches(a: Invoice, b: Invoice) {
  return (
    a.customer === b.customer &&
    a.date === b.date &&
    Math.round(a.total * 100) === Math.round(b.total * 100)
  );
}
export function invoiceBody(x: Invoice, id: string) {
  return {
    CustomerRef: { value: x.customer },
    TxnDate: x.date,
    DueDate: x.due,
    PrivateNote: "Loop draft " + id,
    ...(x.ach ? { AllowOnlineACHPayment: true, AllowOnlineCreditCardPayment: false } : {}),
    Line: x.lines.map((l) => ({
      Amount: l.amount,
      Description: l.description,
      DetailType: "SalesItemLineDetail",
      SalesItemLineDetail: {
        ItemRef: { value: l.item },
        Qty: l.qty,
        UnitPrice: l.rate,
      },
    })),
  };
}
