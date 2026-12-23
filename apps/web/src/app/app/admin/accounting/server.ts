import "server-only";
import { prisma, type Prisma } from "@emgloop/database";
import { requireWorkspacePermission } from "../../../../workspaces/guard";
import { notFound } from "next/navigation";
import {
  randomBytes,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import { invoicePayments, type Snapshot, type Baseline, type Invoice, type View, type Draft } from "./model";
export type DB = Prisma.TransactionClient;
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York" }).format(
    new Date(),
  );
export const home = "https://app.emgloop.com/app/admin/accounting";
export const callback = home + "/callback";
export const digest = (v: string) =>
  createHash("sha256").update(v).digest("hex");
export const configured = () =>
  !!(
    process.env.LOOP_QBO_CLIENT_ID &&
    process.env.LOOP_QBO_CLIENT_SECRET &&
    /^[a-f0-9]{64}$/i.test(process.env.LOOP_QBO_KEY || "") &&
    process.env.CONTEXT !== "deploy-preview" &&
    process.env.CONTEXT !== "branch-deploy"
  );
export type Account = {
  org: string;
  realm: string;
  owner_id: string;
  company: string;
  current_book: Snapshot;
  baseline: Baseline;
  revision: number;
  token_box: string | null;
  updated: Date;
};
export async function access(write = false) {
  const s = await requireWorkspacePermission(
    "ADMIN",
    "intelligence",
    write ? "update" : "view",
  );
  if (!["OWNER", "ADMIN"].includes(s.systemRole)) notFound();
  const [a] = await prisma.$queryRaw<
    Account[]
  >`SELECT org,realm,owner_id,company,current_book,baseline,revision,token_box,updated FROM loop_books.account WHERE owner_id=${s.userId} AND org=${s.organizationId}`;
  if (!a) notFound();
  return a;
}
/** Connector read matches accounting's owner + tenant boundary. Never selects the credential box. */
export async function readConnectorBookSnapshot(p:{organizationId:string;userId:string;systemRole:string},page:number,limit:number){
  if(!['OWNER','ADMIN'].includes(p.systemRole))return null;
  const [a]=await prisma.$queryRaw<{company:string;current_book:Snapshot;updated:Date}[]>`
    SELECT company,current_book,updated FROM loop_books.account WHERE owner_id=${p.userId} AND org=${p.organizationId}`;
  if(!a)return null;
  const invoices=a.current_book.invoices;
  return {company:a.company,asOf:a.updated,bookDate:a.current_book.date,source:a.current_book.source,
    totalInvoices:invoices.length,page,items:invoices.slice((page-1)*limit,page*limit).map(i=>({id:i.id,customer:i.name,number:i.num,date:i.date,due:i.due,total:i.total,open:i.open}))};
}
export async function view(a: Account): Promise<View> {
  const drafts = await prisma.$queryRaw<
    Draft[]
  >`SELECT id::text id,data,status,remote_id remote FROM loop_books.drafts WHERE org=${a.org} ORDER BY created DESC`;
  const history = await prisma.$queryRaw<
    { action: string; day: string }[]
  >`SELECT action,to_char(logged AT TIME ZONE 'America/New_York','YYYY-MM-DD HH24:MI') AS day FROM loop_books.activity WHERE org=${a.org} ORDER BY id DESC LIMIT 60`;
  return {
    company: a.company,
    realm: a.realm,
    book: a.current_book,
    base: a.baseline,
    revision: a.revision,
    drafts,
    history,
    connected: !!a.token_box,
    configured: configured(),
    today: today(),
    updated: a.updated.toISOString(),
  };
}
export async function log(db: DB, a: Account, action: string) {
  await db.$executeRaw`INSERT INTO loop_books.activity(org,actor,action) VALUES(${a.org},${a.owner_id},${action})`;
}
type Token = { access_token: string; refresh_token: string; end: number };
const key = () => Buffer.from(process.env.LOOP_QBO_KEY!, "hex");
export function seal(a: Account, t: Token) {
  const iv = randomBytes(12),
    c = createCipheriv("aes-256-gcm", key(), iv);
  c.setAAD(Buffer.from(a.org + ":" + a.realm));
  const body = Buffer.concat([c.update(JSON.stringify(t)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
function read(a: Account, box: string): Token {
  const raw = Buffer.from(box, "base64"),
    d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  d.setAAD(Buffer.from(a.org + ":" + a.realm));
  d.setAuthTag(raw.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString(),
  );
}
const basic = () =>
  "Basic " +
  Buffer.from(
    process.env.LOOP_QBO_CLIENT_ID + ":" + process.env.LOOP_QBO_CLIENT_SECRET,
  ).toString("base64");
export async function exchange(params: Record<string, string>): Promise<Token> {
  if (!configured()) throw Error("Connection unavailable");
  const r = await fetch(
    "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
    {
      method: "POST",
      cache: "no-store",
      headers: {
        Authorization: basic(),
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!r.ok) throw Error("Token unavailable");
  const t = await r.json();
  if (!t.access_token || !t.refresh_token || !Number.isFinite(t.expires_in))
    throw Error("Incomplete credentials");
  return {
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    end: Date.now() + 1000 * t.expires_in,
  };
}
export async function bearer(a: Account) {
  if (!configured()) throw Error("Configuration required");
  return prisma.$transaction(
    async (db) => {
      const [row] = await db.$queryRaw<
        { token_box: string | null }[]
      >`SELECT token_box FROM loop_books.account WHERE org=${a.org} AND owner_id=${a.owner_id} FOR UPDATE`;
      if (!row?.token_box) throw Error("Connect QuickBooks");
      let t = read(a, row.token_box);
      if (t.end < Date.now() + 120000) {
        t = await exchange({
          grant_type: "refresh_token",
          refresh_token: t.refresh_token,
        });
        await db.$executeRaw`UPDATE loop_books.account SET token_box=${seal(a, t)} WHERE org=${a.org}`;
      }
      return t.access_token;
    },
    { timeout: 16000 },
  );
}
export async function revoke(a: Account) {
  if (!a.token_box || !configured()) throw Error("Not connected");
  const r = await fetch(
    "https://developer.api.intuit.com/v2/oauth2/tokens/revoke",
    {
      method: "POST",
      headers: {
        Authorization: basic(),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ token: read(a, a.token_box).refresh_token }),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!r.ok) throw Error("Revoke failed");
  await prisma.$transaction(async (db) => {
    await db.$executeRaw`UPDATE loop_books.account SET token_box=NULL,nonce_hash=NULL WHERE org=${a.org}`;
    await log(db, a, "Disconnected QuickBooks");
  });
}
export async function api(
  a: Account,
  token: string,
  path: string,
  body?: unknown,
) {
  const r = await fetch(
    "https://quickbooks.api.intuit.com/v3/company/" + a.realm + "/" + path,
    {
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!r.ok) throw Error("QuickBooks unavailable");
  return r.json();
}
type Row = {
  Id: string;
  DisplayName: string;
  Name: string;
  DocNumber: string;
  CustomerRef: { value: string; name: string };
  TxnDate: string;
  DueDate: string;
  TotalAmt: number;
  Balance: number;
  CurrencyRef?: { value: string };
  Line?: {
    LinkedTxn?: { TxnId?: string; TxnType?: string }[];
    Description?: string;
    Amount?: number;
    SalesItemLineDetail?: {
      ItemRef?: { value: string; name: string };
      Qty?: number;
      UnitPrice?: number;
    };
  }[];
};
export function normalize(r: Row): Invoice {
  if (
    !r.Id ||
    !r.CustomerRef?.value ||
    !r.TxnDate ||
    !Number.isFinite(r.TotalAmt) ||
    !Number.isFinite(r.Balance) ||
    (r.CurrencyRef && r.CurrencyRef.value !== "USD")
  )
    throw Error("Unsupported invoice");
  return {
    id: r.Id,
    customer: r.CustomerRef.value,
    name: r.CustomerRef.name || r.CustomerRef.value,
    num: r.DocNumber || r.Id,
    date: r.TxnDate,
    due: r.DueDate || r.TxnDate,
    total: r.TotalAmt,
    open: r.Balance,
    lines: (r.Line || [])
      .filter((l) => l.SalesItemLineDetail)
      .map((l) => {
        const d = l.SalesItemLineDetail!;
        if (typeof l.Amount !== "number" || !Number.isFinite(l.Amount))
          throw Error("Missing line amount");
        return {
          item: d.ItemRef?.value || "",
          name: d.ItemRef?.name || "",
          qty: d.Qty ?? 1,
          rate: d.UnitPrice ?? l.Amount / (d.Qty || 1),
          amount: l.Amount,
          description: l.Description || "",
        };
      }),
  };
}
export async function fetchBook(a: Account): Promise<Snapshot> {
  const token = await bearer(a),
    date = today();
  async function query(entity: string, where = "") {
    const rows: Row[] = [];
    for (let i = 1; i <= 50000; i += 500) {
      const q =
        "SELECT * FROM " +
        entity +
        where +
        " ORDERBY Id STARTPOSITION " +
        i +
        " MAXRESULTS 500";
      const result = await api(
        a,
        token,
        "query?query=" + encodeURIComponent(q),
      );
      if (!result.QueryResponse) throw Error("Invalid data");
      const page: Row[] = result.QueryResponse[entity] || [];
      rows.push(...page);
      if (page.length < 500) return rows;
    }
    throw Error("Review large import");
  }
  const [invs, clients, products] = await Promise.all([
    query(
      "Invoice",
      " WHERE TxnDate >= '2026-01-01' AND TxnDate <= '" + date + "'",
    ),
    query("Customer"),
    query("Item"),
  ]);
  const invoices = invs
    .map(normalize)
    .sort((x, y) => y.date.localeCompare(x.date));
  if (
    !invoices.length ||
    new Set(invoices.map((x) => x.id)).size !== invoices.length ||
    !clients.length ||
    !products.length
  )
    throw Error("Incomplete response");
  // Missing payment history must never be represented as zero payments.
  const payments = await query("Payment", " WHERE TxnDate >= '2026-01-01' AND TxnDate <= '" + date + "'")
    .then(rows => invoicePayments(rows, invoices)).catch(() => undefined);
  return {
    ...(payments === undefined ? {} : { payments }),
    source: "QuickBooks API",
    date,
    invoices,
    customers: Object.fromEntries(clients.map((c) => [c.Id, c.DisplayName])),
    items: Object.fromEntries(products.map((c) => [c.Id, c.Name])),
  };
}
