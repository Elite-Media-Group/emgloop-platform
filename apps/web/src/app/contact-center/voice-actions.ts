"use server";
import { prisma } from "@emgloop/database";
import { identity } from "./server";
import { voiceAccess } from "./voice-access";
export async function registerTestPhone() {
  const user = await identity(prisma);
  return voiceAccess(user, process.env, Math.floor(Date.now() / 1000));
}
import { verifiedLeg } from "./source-lookup";
import { resolveRoute, type Directory } from "./sources";
export async function ringingSource(sid: string) {
  const user = await identity(prisma);
  if (!user) return null;
  const leg = await verifiedLeg(user, sid);
  if (!leg) return null;
  const [row] = await prisma.$queryRaw<
    { book: Directory | null }[]
  >`SELECT settings->'directory' book FROM loop_center.firms WHERE id=${user.firm}`;
  return row?.book ? (resolveRoute(row.book, leg.did, leg.time) ?? null) : null;
}
