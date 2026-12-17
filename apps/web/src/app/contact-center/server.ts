import "server-only";
import { inventory } from "./source-lookup";
import { prisma, type Prisma } from "@emgloop/database";
import { cookies } from "next/headers";
import { requireWorkspacePermission } from "../../workspaces/guard";
import { allowed } from "../app/admin/contact-center/costs/access";
import { notFound } from "next/navigation";
import { hashToken } from "../../auth/auth";
import {
  check,
  blankUsage,
  type Desk,
  type Entry,
  type Firm,
  type Item,
  type Member,
  type Usage,
} from "./domain";
export type DB = Prisma.TransactionClient;
export const cookie = "loop_center_session";
export const period = () => new Date().toISOString().slice(0, 7);
export async function staff(write = false) {
  const s = await requireWorkspacePermission(
    "ADMIN",
    "intelligence",
    write ? "update" : "view",
  );
  if (!allowed(s)) notFound();
  return s;
}
export async function identity(db: DB) {
  const token = cookies().get(cookie)?.value;
  if (!token) return null;
  const [x] = await db.$queryRaw<{ id: string; firm: string; role: string }[]>`
 SELECT m.id,m.firm,m.role FROM loop_center.sessions s JOIN loop_center.members m ON m.id=s.member
 JOIN loop_center.firms f ON f.id=m.firm WHERE s.digest=${hashToken(token)} AND s.expires>now() AND m.active AND f.status='Active'`;
  return x ?? null;
}
export async function firms(db: DB, org: string) {
  return db.$queryRaw<
    (Firm & {
      requested: string | null;
      crm: string | null;
      contacts: number;
      calls: number;
      usage: Usage | null;
      members: Member[];
    })[]
  >`
 SELECT f.id,(SELECT requested FROM loop_center.billing b WHERE b.firm=f.id) requested,f.crm,f.name,f.vertical,f.plan,f.seats,f.status,f.revision,f.settings,
 to_char(f.trial_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') trial,
 (SELECT count(*)::int FROM loop_center.records r WHERE r.firm=f.id) contacts,
 (SELECT count(*)::int FROM loop_center.events e WHERE e.firm=f.id AND e.kind='Call logged' AND to_char(e.logged AT TIME ZONE 'UTC','YYYY-MM')=${period()}) calls,
 (SELECT u.data FROM loop_center.usage u WHERE u.firm=f.id AND u.period=${period()} ORDER BY revision DESC LIMIT 1) usage,
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'email',m.email,'role',m.role,'active',m.active,'presence',m.presence,'joined',m.secret IS NOT NULL) ORDER BY m.name) FROM loop_center.members m WHERE m.firm=f.id),'[]'::jsonb) members
 FROM loop_center.firms f WHERE f.org=${org} ORDER BY f.created DESC`;
}
export type Account = Awaited<ReturnType<typeof firms>>[number];
export async function readDesk(
  db: DB,
  auth: { firm: string; id: string; role: string },
  internal = false,
): Promise<Desk> {
  const id = auth.firm;
  const [firm] = await db.$queryRaw<
    Firm[]
  >`SELECT id,name,vertical,plan,seats,status,revision,settings,to_char(trial_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') trial FROM loop_center.firms WHERE id=${id} AND status='Active'`;
  check(firm, "Workspace unavailable.");
  const members = await db.$queryRaw<
    Member[]
  >`SELECT id,name,role,active,presence,secret IS NOT NULL AS joined, CASE WHEN ${auth.role === "Manager"} THEN email ELSE NULL END email FROM loop_center.members WHERE firm=${id} ORDER BY name`;
  const seeAll = internal || auth.role !== "Agent";
  const items = (
    await db.$queryRaw<
      { data: Item }[]
    >`SELECT data FROM loop_center.records WHERE firm=${id} AND (${seeAll} OR owner IS NULL OR owner=${auth.id}) ORDER BY updated DESC`
  ).map((x) => x.data);
  const events = await db.$queryRaw<
    Entry[]
  >`SELECT e.id::text id,e.item,e.actor,e.kind,e.detail,to_char(e.logged AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
 FROM loop_center.events e JOIN loop_center.records r ON r.firm=e.firm AND r.id=e.item WHERE e.firm=${id} AND (${seeAll} OR r.owner IS NULL OR r.owner=${auth.id}) ORDER BY e.id DESC LIMIT 2000`;
  const enrolled =
    process.env.LOOP_CENTER_VOICE_PILOT === "enabled" &&
    process.env.LOOP_CENTER_VOICE_PILOT_FIRM === id
      ? (process.env.LOOP_CENTER_VOICE_PILOT_MEMBERS || "")
          .split(",")
          .slice(0, 2)
          .map((v) => v.trim())
      : [];
  if (!internal && auth.role === "Manager")
    for (const m of members) m.enrolled = enrolled.includes(m.id);
  if (!internal && auth.role !== "Manager") {
    const hidden = new Set(items.filter((x) => x.archived).map((x) => x.id));
    for (const item of items) item.value = 0;
    for (let i = items.length - 1; i >= 0; i--)
      if (items[i]?.archived) items.splice(i, 1);
    const ownCalls = new Set(
      events
        .filter((e) => e.actor === auth.id && e.kind === "Call logged")
        .map((e) => e.id),
    );
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!;
      if (
        hidden.has(e.item || "") ||
        (e.kind === "Quality review" && !ownCalls.has(e.detail.call || ""))
      )
        events.splice(i, 1);
    }
  }
  const result: Desk = {
    firm,
    me: auth.id,
    voicePilot:
      !internal &&
      process.env.LOOP_CENTER_VOICE_PILOT === "enabled" &&
      process.env.LOOP_CENTER_VOICE_PILOT_FIRM === id &&
      !!process.env.LOOP_CENTER_VOICE_PILOT_MEMBERS?.split(",")
        .slice(0, 2)
        .some((x) => x.trim() === auth.id),
    members,
    items,
    events,
    period: period(),
  };
  if (auth.role !== "Manager") delete firm.settings.directory;
  else
    result.inventory = [
      ...inventory(id),
      ...(firm.settings.directory?.numbers || []),
    ];
  if (auth.role === "Manager") {
    const [u] = await db.$queryRaw<
      { data: Usage }[]
    >`SELECT data FROM loop_center.usage WHERE firm=${id} AND period=${period()} ORDER BY revision DESC LIMIT 1`;
    if (u)
      result.usage = {
        ...blankUsage,
        ...u.data,
        cost: 0,
        other: 0,
        voice: (u.data.grid + u.data.voice) * 1.3,
        grid: 0,
      };
  }
  return result;
}
export async function portal() {
  const me = await identity(prisma);
  return me ? readDesk(prisma, me) : null;
}
