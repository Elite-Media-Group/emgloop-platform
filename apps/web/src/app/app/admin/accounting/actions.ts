"use server";
import { prisma } from "@emgloop/database";
import { cookies, headers } from "next/headers";
import { randomUUID, randomBytes, createHash } from "crypto";
import { centerReviews } from "./center-server";
import { centerInvoice } from "./center-model";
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
      if (input.center) return { message: "Refresh Contact Center invoices using the Contact Center billing review." };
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
            await db.$executeRaw`UPDATE loop_books.drafts SET data=${JSON.stringify(x)}::jsonb,updated=now() WHERE id::text=${id} AND org=${a.org} AND status='Draft' AND NOT (data ? 'center')`;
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
      if (x.center) {
        const center = x.center;
        const current = (await centerReviews(a.org)).find(r=>r.firm===center.firm && r.period===center.period);
        if (!current || current.revision!==center.revision || current.firmRevision!==center.firmRevision)
          return { message: "Contact Center source changed. Refresh the reviewed draft before posting." };
      }
      const latest = await fetchBook(a);
      if (latest.invoices.some((y) => matches(x, y)))
        return {
          message:
            "A matching invoice already exists in QuickBooks. Refresh the register.",
        };
      draft(x, latest);
      await prisma.$transaction(async (db) => {
        if (x.center) {
          const center=x.center;
          const [firm] = await db.$queryRaw<{revision:number}[]>`SELECT revision FROM loop_center.firms WHERE org=${a.org} AND id=${center.firm} FOR UPDATE`;
          const [usage] = await db.$queryRaw<{revision:number;verified:boolean}[]>`SELECT revision,(data->>'verified')::boolean verified FROM loop_center.usage WHERE firm=${center.firm} AND period=${center.period} ORDER BY revision DESC LIMIT 1`;
          if(firm?.revision!==center.firmRevision || usage?.revision!==center.revision || !usage.verified) throw Error("Contact Center data changed");
        }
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

export async function prepareCenterDraft(p: {
  firm: string; period: string; revision: number; firmRevision: number;
  customer: string; date: string; due: string; subscription: number; did: number; overage: number;
  items: { subscription: string; telco: string; did: string; overage: string };
  ach: boolean; reconciled: boolean;
}): Promise<{ ok?: boolean; message: string }> {
  const a = await access(true);
  try {
    if (p.reconciled !== true) throw Error("Review provider costs and subscription terms first");
    const result = await prisma.$transaction(async db => {
      const [lock] = await db.$queryRaw<{revision: number}[]>`SELECT revision FROM loop_books.account WHERE org=${a.org} AND owner_id=${a.owner_id} FOR UPDATE`;
      if (lock?.revision !== a.revision) throw Error("Accounting changed. Refresh.");
      const review = (await centerReviews(a.org,db)).find(r=>r.firm===p.firm && r.period===p.period);
      if (!review || review.revision!==p.revision || review.firmRevision!==p.firmRevision)
        throw Error("Verified use changed. Refresh.");
      const x = draft(centerInvoice(review,p),a.current_book);
      const keyHex = createHash("sha256").update(JSON.stringify(["center",a.org,p.firm,p.period])).digest("hex").slice(0,32);
      const key = [keyHex.slice(0,8),keyHex.slice(8,12),keyHex.slice(12,16), keyHex.slice(16,20),keyHex.slice(20)].join("-");
      const [existing] = await db.$queryRaw<{status:string}[]>`SELECT status FROM loop_books.drafts WHERE id=${key}::uuid AND org=${a.org} FOR UPDATE`;
      if (existing && existing.status!=="Draft") return {message:"An invoice for this workspace and period was already archived, posted or is posting. Reconcile it before making any correction."};
      if (a.current_book.invoices.some(v=>matches(x,v))) return {message:"A matching invoice exists in QuickBooks. Review the register."};
      const [duplicate] = await db.$queryRaw<{id:string}[]>`SELECT id::text FROM loop_books.drafts WHERE org=${a.org} AND id::text<>${key} AND status<>'Archived' AND data->>'customer'=${x.customer} AND data->>'date'=${x.date} AND (data->>'total')::numeric=${x.total}`;
      if (duplicate) return {message:"A matching draft already exists. Review it in Accounting."};
      if (existing) {
        const n = await db.$executeRaw`UPDATE loop_books.drafts SET data=${JSON.stringify(x)}::jsonb,updated=now() WHERE id=${key}::uuid AND org=${a.org} AND status='Draft'`;
        if (!n) throw Error("Draft changed");
      } else {
        await db.$executeRaw`INSERT INTO loop_books.drafts(id,org,data,actor) VALUES(${key}::uuid,${a.org},${JSON.stringify(x)}::jsonb,${a.owner_id})`;
      }
      await log(db,a,"Contact Center invoice draft reviewed for " + review.period + " · " + key.slice(0,8));
      return {ok:true,message:"Saved one Contact Center invoice draft in Loop. No invoice sent and no payment made."};
    });
    revalidatePath("/app/admin/accounting");
    return result;
  } catch {
    return {message:"Check the reconciled costs, customer and service items, dates and verified usage. Refresh before retrying."};
  }
}
