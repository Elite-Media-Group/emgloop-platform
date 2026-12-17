"use server";
import { verifiedLeg, inventory } from "./source-lookup";
import { updateDirectory, resolveRoute } from "./sources";
import { wrap } from "./wrap";
import { prisma } from "@emgloop/database";
import { randomUUID as uid } from "crypto";
import { cookies } from "next/headers";
import {
  hashToken,
  hashPassword,
  verifyPassword,
  newToken,
} from "../../auth/auth";
import { requirePermission } from "../../auth/guard";
import { identity, staff, readDesk, cookie, period, type DB } from "./server";
import {
  check,
  val,
  number,
  option,
  templates,
  plans,
  transition,
  Issue,
  blankUsage,
  type Input,
  type Settings,
  type Usage,
} from "./domain";
import { sandbox, recharge, balance, account } from "./pay";
import { usagePosting, type Firm } from "./domain";
const now = () => new Date().toISOString();
function fail(e: unknown) {
  return {
    error:
      e instanceof Issue
        ? e.message
        : "Could not save. Refresh and check the record for changes.",
  };
}
function email(x: unknown) {
  const v = val(x, 190, true).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Check email.");
  return v;
}
async function audit(
  db: DB,
  firm: string,
  actor: string,
  kind: string,
  item: string | null = null,
  detail: unknown = {},
) {
  await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,item,detail) VALUES(${firm},${actor},${kind},${item},${JSON.stringify(detail)}::jsonb)`;
}
export async function signIn(p: Input) {
  try {
    const pass = val(p.password, 128, true),
      user = email(p.email),
      code = val(p.code ?? "", 256),
      choice = val(p.choice ?? "", 64);
    const remember = p.remember === "yes";
    const token = newToken();
    const ok = await prisma.$transaction(async (db) => {
      const rows = await db.$queryRaw<
        {
          id: string;
          firm: string;
          secret: string | null;
          company: string;
          role: string;
        }[]
      >`
 SELECT m.id,m.firm,m.secret,f.name AS company,m.role FROM loop_center.members m JOIN loop_center.firms f ON f.id=m.firm
 WHERE m.active AND f.status='Active' AND m.email=${user} AND
 ((${!!code} AND m.invite=${hashToken(code)} AND m.expires>now()) OR
 (${!code} AND m.secret IS NOT NULL AND (m.locked_until IS NULL OR m.locked_until<now()))) ORDER BY m.id FOR UPDATE OF m`;
      const matches = code
        ? rows
        : rows.filter((row) => row.secret && verifyPassword(pass, row.secret));
      if (!matches.length) {
        if (rows.length)
          await db.$executeRaw`UPDATE loop_center.members SET failures=(failures+1)%6,locked_until=CASE WHEN failures>=5 THEN now()+interval '15 minutes' ELSE NULL END WHERE id=ANY(${rows.map((row) => row.id)}::text[])`;
        return false;
      }
      if (!code && !choice && matches.length > 1)
        return matches.map(({ id, company, role }) => ({
          key: id,
          label: company + " · " + role,
        }));
      const m =
        choice && !code ? matches.find((row) => row.id === choice) : matches[0];
      if (!m) return false;
      if (code) {
        check(
          pass.length >= 12,
          "Choose a password of at least 12 characters.",
        );
        await db.$executeRaw`UPDATE loop_center.members SET secret=${hashPassword(pass)},invite=null,expires=null WHERE id=${m.id}`;
      }
      await db.$executeRaw`UPDATE loop_center.members SET failures=0,locked_until=null WHERE id=${m.id}`;
      await db.$executeRaw`DELETE FROM loop_center.sessions WHERE member=${m.id} AND expires<=now()`;
      await db.$executeRaw`INSERT INTO loop_center.sessions(digest,member,expires) VALUES(${hashToken(token)},${m.id},now()+CASE WHEN ${remember} THEN interval '7 days' ELSE interval '12 hours' END)`;
      await audit(db, m.firm, m.id, code ? "Activated" : "Signed in");
      return true;
    });
    if (Array.isArray(ok)) return { error: "", choices: ok };
    check(
      ok,
      "Check your details or request a fresh activation link. Repeated failures pause sign-in for 15 minutes.",
    );
    cookies().set(cookie, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: remember ? 604800 : 43200,
    });
    return { error: "" };
  } catch (e) {
    return fail(e);
  }
}
export async function signOut() {
  const t = cookies().get(cookie)?.value;
  if (t)
    await prisma.$executeRaw`DELETE FROM loop_center.sessions WHERE digest=${hashToken(t)}`;
  cookies().delete(cookie);
}
async function member(
  db: DB,
  firm: string,
  p: Input,
  actor: string,
  seats: number,
) {
  const code = newToken(),
    hash = hashToken(code),
    target = p.member ?? "";
  const [current] = await db.$queryRaw<
    { id: string; active: boolean }[]
  >`SELECT id,active FROM loop_center.members WHERE firm=${firm} AND id=${target}`;
  if (p.op === "invite" || (p.op === "reset" && !current?.active)) {
    const [n] = await db.$queryRaw<
      { n: number }[]
    >`SELECT count(*)::int n FROM loop_center.members WHERE firm=${firm} AND active`;
    check(
      n && n.n < seats,
      "All seats assigned. Free a seat or increase the limit.",
    );
  }
  if (p.op === "invite") {
    const role = option(p.role, ["Manager", "Agent", "Observer"]);
    const count =
      await db.$executeRaw`INSERT INTO loop_center.members(id,firm,name,email,role,invite,expires) VALUES(${uid()},${firm},${val(p.name, 90, true)},${email(p.email)},${role},${hash},now()+interval '48 hours') ON CONFLICT DO NOTHING`;
    check(count, "Email already exists. Use reset access instead.");
  } else {
    check(current && target !== actor, "Cannot change this account.");
    const enabled = p.op === "reset";
    await db.$executeRaw`UPDATE loop_center.members SET active=${enabled},presence='Offline',secret=null,invite=${enabled ? hash : null},expires=now()+interval '48 hours' WHERE firm=${firm} AND id=${target}`;
    await db.$executeRaw`DELETE FROM loop_center.sessions WHERE member=${target}`;
    if (!enabled)
      await db.$executeRaw`UPDATE loop_center.records SET owner=null,revision=revision+1,data=(data-'active')||jsonb_build_object('owner','','revision',revision+1),updated=now() WHERE firm=${firm} AND owner=${target}`;
  }
  await audit(db, firm, actor, p.op!, null, { target });
  return p.op === "disable" ? "" : code;
}
export async function manage(p: Input) {
  const s = await staff(true);
  let ref = "";
  try {
    const result = await prisma.$transaction(async (db) => {
      let id = val(p.firm ?? "", 60);
      const action = option(p.op, [
        "create",
        "update",
        "invite",
        "disable",
        "reset",
        "usage",
      ]);
      if (action === "create") {
        id = uid();
        const tier = option(p.plan, plans),
          vertical = option(p.vertical, Object.keys(templates)),
          seats = number(p.seats, 500);
        check(
          Number.isInteger(seats) && seats >= 1,
          "Enter a whole seat count.",
        );
        await db.$executeRaw`INSERT INTO loop_center.firms(id,org,name,vertical,plan,seats,trial_end) VALUES(${id},${s.organizationId},${val(p.company, 90, true)},${vertical},${tier},${seats}::int,CASE WHEN ${p.trial === "yes"} THEN now()+interval '30 days' ELSE NULL END)`;
        await audit(db, id, s.userId, "Workspace created");
        return {
          error: "",
          firm: id,
          code: await member(
            db,
            id,
            { ...p, op: "invite", role: "Manager" },
            s.userId,
            seats,
          ),
        };
      }
      const [f] = await db.$queryRaw<
        Firm[]
      >`SELECT * FROM loop_center.firms WHERE id=${id} AND org=${s.organizationId} FOR UPDATE`;
      check(f, "Workspace not found.");
      if (action === "update") {
        const seats = number(p.seats, 500),
          status = option(p.status, ["Active", "Suspended"]);
        const [n] = await db.$queryRaw<
          { n: number }[]
        >`SELECT count(*)::int n FROM loop_center.members WHERE firm=${id} AND active`;
        check(
          n && seats >= Math.max(1, n.n) && Number.isInteger(seats),
          "Seat limit must cover active accounts.",
        );
        check(f.revision === Number(p.rev), "Refresh before saving changes.");
        await db.$executeRaw`UPDATE loop_center.firms SET plan=${option(p.plan, plans)},status=${status},seats=${seats}::int,revision=revision+1,trial_end=CASE WHEN ${p.end === "yes"} THEN NULL ELSE trial_end END WHERE id=${id}`;
        await db.$executeRaw`UPDATE loop_center.billing SET requested=NULL,revision=revision+1 WHERE firm=${id} AND requested=${p.plan}`;
        if (status === "Suspended")
          await db.$executeRaw`DELETE FROM loop_center.sessions WHERE member IN (SELECT id FROM loop_center.members WHERE firm=${id})`;
      } else if (action === "usage") {
        const u: Usage = { ...blankUsage, verified: true };
        for (const k of Object.keys(u) as (keyof Usage)[]) {
          if (k !== "verified") u[k] = number(p[k]);
        }
        u.revision++;
        check(p.period === period(), "Reporting month changed. Refresh.");
        const n =
          await db.$executeRaw`INSERT INTO loop_center.usage(firm,period,revision,data,editor)
 SELECT ${id},${period()},${u.revision}::int,${JSON.stringify(u)}::jsonb,${s.userId}
 WHERE (SELECT coalesce(max(revision),0) FROM loop_center.usage WHERE firm=${id} AND period=${period()})=${u.revision - 1} ON CONFLICT DO NOTHING`;
        check(n, "Usage changed. Refresh and review.");
        if (sandbox()) {
          const month = period();
          const [row] = await db.$queryRaw<
            { posted: string }[]
          >`SELECT coalesce(-sum(delta),0)::text posted FROM loop_center.ledger WHERE firm=${id} AND kind=${"Usage " + month}`;
          const prefs = await account(db, id);
          const { delta, crossed } = usagePosting(
            f,
            u,
            Number(row!.posted),
            await balance(db, id),
            prefs.threshold,
          );
          if (delta) {
            const key = ["usage", id, month, u.revision].join("-");
            await db.$executeRaw`INSERT INTO loop_center.ledger(ref,firm,kind,amount,delta) VALUES(${key},${id},${"Usage " + month},${delta},${delta})`;
            if (prefs.auto_enabled && crossed) ref = key;
          }
        }
      } else
        return {
          error: "",
          firm: id,
          code: await member(db, id, p, s.userId, f.seats),
        };
      await audit(db, id, s.userId, action);
      return { error: "", firm: id, code: "" };
    });
    if (ref)
      try {
        await recharge(result.firm, ref);
      } catch {
        return {
          error:
            "Usage saved. Check the failed test recharge in Stripe and refresh.",
        };
      }
    return result;
  } catch (e) {
    return fail(e);
  }
}
export async function refreshDesk() {
  const auth = await identity(prisma);
  if (!auth) return null;
  return readDesk(prisma, auth);
}
export async function mutate(p: Input) {
  try {
    const actor = p.op === "wrap" ? await identity(prisma) : null;
    const leg = actor ? await verifiedLeg(actor, p.session || "") : undefined;
    return await prisma.$transaction(
      async (db) => {
        const first = await identity(db);
        check(first, "Sign in again.");
        await db.$queryRaw`SELECT id FROM loop_center.firms WHERE id=${first.firm} FOR UPDATE`;
        const a = await identity(db);
        check(a && a.firm === first.firm, "Session expired.");
        const d = await readDesk(db, a, true);
        if (p.op === "presence") {
          await db.$executeRaw`UPDATE loop_center.members SET presence=${option(p.presence, ["Available", "Away", "Offline"])} WHERE id=${a.id}`;
        } else if (p.op === "directory") {
          check(a.role === "Manager", "Manager access required.");
          const book = updateDirectory(
            d.firm,
            p,
            [
              ...inventory(a.firm),
              ...(d.firm.settings.directory?.numbers || []),
            ],
            uid(),
            Date.now(),
          );
          await db.$executeRaw`UPDATE loop_center.firms SET settings=jsonb_set(settings,'{directory}',${JSON.stringify(book)}::jsonb),revision=revision+1 WHERE id=${a.firm}`;
          await audit(db, a.firm, a.id, "Campaign sources updated", null, {
            action: p.action,
            campaign: p.campaign,
            did: p.did || p.numbers,
          });
        } else if (p.op === "settings") {
          check(
            a.role === "Manager" && Number(p.rev) === d.firm.revision,
            "Manager access and current version required.",
          );
          const questions = val(p.questions, 3000, true)
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean);
          check(
            questions.length >= 1 &&
              questions.length <= 16 &&
              new Set(questions).size === questions.length &&
              questions.every(
                (x) =>
                  x.length <= 160 &&
                  !["__proto__", "constructor", "prototype"].includes(x),
              ),
            "Use 1–16 unique questions, each up to 160 characters.",
          );
          const settings: Settings = {
            ...d.firm.settings,
            questions,
            brand: val(p.brand ?? "", 60),
            follow: number(p.follow, 720),
            limit: number(p.limit, 100000),
            overages: p.overages === "yes",
          };
          await db.$executeRaw`UPDATE loop_center.firms SET settings=${JSON.stringify(settings)}::jsonb,revision=revision+1 WHERE id=${a.firm}`;
          await audit(db, a.firm, a.id, "Settings changed");
        } else if (["invite", "disable", "reset"].includes(p.op!)) {
          check(a.role === "Manager", "Manager access required.");
          return {
            error: "",
            code: await member(db, a.firm, p, a.id, d.firm.seats),
          };
        } else {
          if (p.op === "wrap") {
            const session = val(p.session, 80, true);
            const [prior] = await db.$queryRaw<
              { item: string }[]
            >`SELECT item FROM loop_center.events WHERE firm=${a.firm} AND actor=${a.id} AND kind='Call logged' AND detail->>'session'=${session} LIMIT 1`;
            if (prior) return { error: "", item: prior.item };
          }
          let source;
          if (leg && actor?.id === a.id && actor.firm === a.firm) {
            const [row] = await db.$queryRaw<
              { book: import("./sources").Directory | null }[]
            >`SELECT settings->'directory' book FROM loop_center.firms WHERE id=${a.firm}`;
            if (row?.book) source = resolveRoute(row.book, leg.did, leg.time);
          }
          const { item, e } =
            p.op === "wrap"
              ? wrap(d, p, now(), uid(), source)
              : transition(d, p, now(), uid());
          if (p.op === "new" || (p.op === "wrap" && !p.id)) {
            await db.$executeRaw`INSERT INTO loop_center.records(id,firm,owner,data) VALUES(${item.id},${a.firm},${item.owner || null},${JSON.stringify(item)}::jsonb)`;
          } else {
            const n =
              await db.$executeRaw`UPDATE loop_center.records SET owner=${item.owner || null},data=${JSON.stringify(item)}::jsonb,revision=revision+1,updated=now() WHERE id=${item.id} AND firm=${a.firm} AND revision=${item.revision - 1}`;
            check(n, "Refresh to see the latest record.");
          }
          await audit(db, a.firm, a.id, e.kind, item.id, e.detail);
          return { error: "", item: item.id };
        }
        return { error: "" };
      },
      { timeout: 15000 },
    );
  } catch (e) {
    return fail(e);
  }
}
export async function linkCompany(firm: string, crm: string) {
  const s = await staff(true);
  await requirePermission("customers", "view");
  try {
    const id = val(crm, 150);
    const saved = await prisma.$transaction(async (db) => {
      const n =
        await db.$executeRaw`UPDATE loop_center.firms SET crm=${id || null},revision=revision+1 WHERE id=${firm} AND org=${s.organizationId} AND (${!id} OR EXISTS(SELECT id FROM customers WHERE id=${id} AND "organizationId"=${s.organizationId}))`;
      check(n, "No matching CRM record in this organization.");
      await audit(db, firm, s.userId, "CRM link updated");
      return n;
    });
    return { error: saved ? "" : "Link unavailable." };
  } catch (e) {
    return fail(e);
  }
}
