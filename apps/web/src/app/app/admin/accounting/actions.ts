"use server";
import { prisma } from "@emgloop/database";
import { cookies, headers } from "next/headers";
import { randomUUID, randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import {
  access,
  api,
  callback,
  bearer,
  configured,
  digest,
  fetchBook,
  log,
  normalize,
  revoke,
  home,
} from "./server";
import { draft, invoiceBody, matches, type Invoice } from "./model";
export async function bookAction(
  op: string,
  id = "",
  input?: Invoice,
  revision?: number,
): Promise<{ message: string; url?: string; ok?: boolean }> {
  const a = await access(true);
  const done = (message: string) => {
    revalidatePath("/app/admin/accounting");
    return { message, ok: true };
  };
  try {
    if (op === "save" && input) {
      const x = draft(input, a.current_book);
      if (a.current_book.invoices.some((v) => matches(x, v)))
        return {
          message:
            "A matching customer, date and total already exist in QuickBooks. Check the invoice first.",
        };
      return await prisma.$transaction(async (db) => {
        const [lock] = await db.$queryRaw<
          { revision: number }[]
        >`SELECT revision FROM loop_books.account WHERE org=${a.org} FOR UPDATE`;
        if (lock?.revision !== a.revision) throw Error();
        const [dup] = await db.$queryRaw<
          { id: string }[]
        >`SELECT id::text FROM loop_books.drafts WHERE org=${a.org} AND status<>'Archived' AND data->>'customer'=${x.customer} AND data->>'date'=${x.date} AND (data->>'total')::numeric=${x.total} AND id::text<>${id}`;
        if (dup) return { message: "A matching draft already exists." };
        const key = id || randomUUID();
        if (id) {
          const n =
            await db.$executeRaw`UPDATE loop_books.drafts SET data=${JSON.stringify(x)}::jsonb,updated=now() WHERE id::text=${id} AND org=${a.org} AND status='Draft'`;
          if (!n) throw Error();
        } else
          await db.$executeRaw`INSERT INTO loop_books.drafts(id,org,data,actor) VALUES(${key}::uuid,${a.org},${JSON.stringify(x)}::jsonb,${a.owner_id})`;
        await log(
          db,
          a,
          (id ? "Edited" : "Saved") + " local draft " + key.slice(0, 8),
        );
        return done("Saved to Loop only. Nothing sent or booked.");
      });
    }
    if (op === "archive") {
      await prisma.$transaction(async (db) => {
        if (
          !(await db.$executeRaw`UPDATE loop_books.drafts SET status='Archived',updated=now() WHERE id::text=${id} AND org=${a.org} AND status='Draft'`)
        )
          throw Error();
        await log(db, a, "Archived draft " + id.slice(0, 8));
      });
      return done("Draft archived.");
    }
    if (!configured() || headers().get("host") !== new URL(home).host)
      return { message: "Production credentials required." };
    if (op === "connect") {
      const state = randomBytes(32).toString("hex");
      await prisma.$executeRaw`UPDATE loop_books.account SET nonce_hash=${digest(state)},nonce_until=now()+interval '10 minutes' WHERE org=${a.org}`;
      cookies().set("loop_qbo_state", state, {
        secure: true,
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 600,
      });
      return {
        message: "Opening Intuit",
        url:
          "https://appcenter.intuit.com/connect/oauth2?" +
          new URLSearchParams({
            client_id: process.env.LOOP_QBO_CLIENT_ID!,
            response_type: "code",
            scope: "com.intuit.quickbooks.accounting",
            redirect_uri: callback,
            state,
          }),
      };
    }
    if (op === "disconnect") {
      await revoke(a);
      return done(
        "Connection revoked. Existing financial records remain in Loop.",
      );
    }
    if (op === "sync") {
      const book = await fetchBook(a);
      await prisma.$transaction(async (db) => {
        if (
          !(await db.$executeRaw`UPDATE loop_books.account SET current_book=${JSON.stringify(book)}::jsonb,revision=revision+1,updated=now() WHERE org=${a.org} AND revision=${a.revision} AND token_box IS NOT NULL`)
        )
          throw Error();
        await log(
          db,
          a,
          "Refreshed " +
            book.invoices.length +
            " invoices and active customers and items",
        );
      });
      return done(
        "Invoice register refreshed. Dated statements remain separate.",
      );
    }
    if (op === "post" && a.token_box && revision === a.revision) {
      const token = await bearer(a);
      const [row] = await prisma.$queryRaw<
        { data: Invoice }[]
      >`SELECT data FROM loop_books.drafts WHERE org=${a.org} AND id::text=${id} AND status='Draft'`;
      if (
        !row ||
        !input ||
        JSON.stringify(draft(input, a.current_book)) !==
          JSON.stringify(draft(row.data, a.current_book))
      )
        return { message: "Draft changed. Refresh before posting." };
      const x = draft(row.data, a.current_book);
      const latest = await fetchBook(a);
      if (latest.invoices.some((y) => matches(x, y)))
        return {
          message:
            "A matching invoice already exists in QuickBooks. Refresh the register.",
        };
      draft(x, latest);
      await prisma.$transaction(async (db) => {
        if (
          !(await db.$executeRaw`UPDATE loop_books.drafts SET status='Posting',updated=now() WHERE org=${a.org} AND id::text=${id} AND status='Draft' AND data=${JSON.stringify(row.data)}::jsonb AND EXISTS(SELECT 1 FROM loop_books.account WHERE org=${a.org} AND revision=${revision} AND token_box IS NOT NULL)`)
        )
          throw Error();
        await log(
          db,
          a,
          "Started recording " + id.slice(0, 8) + " in QuickBooks",
        );
      });
      const result = await api(
        a,
        token,
        "invoice?requestid=" + encodeURIComponent(id),
        invoiceBody(x, id),
      );
      const inv = normalize(result.Invoice);
      await prisma.$transaction(async (db) => {
        await db.$executeRaw`UPDATE loop_books.drafts SET status='Recorded',remote_id=${inv.id},updated=now() WHERE org=${a.org} AND id::text=${id}`;
        await db.$executeRaw`UPDATE loop_books.account SET revision=revision+1 WHERE org=${a.org}`;
        await log(db, a, "Recorded invoice #" + inv.num + " without sending");
      });
      return done(
        "Recorded #" +
          inv.num +
          " in QuickBooks. Refresh invoices to see it. No email sent.",
      );
    }
    return { message: "Refresh before trying again." };
  } catch {
    return {
      message:
        op === "post"
          ? "Check QuickBooks before retrying. Pending posts are locked to prevent duplicates."
          : op === "save"
            ? "Check customer, dates, descriptions, quantities and totals. Reload if the draft changed."
            : "Unable to finish. Refresh and verify QuickBooks access.",
    };
  }
}
