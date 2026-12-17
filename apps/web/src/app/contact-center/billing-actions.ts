"use server";
import { prisma } from "@emgloop/database";
import { identity } from "./server";
import { check, val, number, option, plans, Issue } from "./domain";
import { account, billingView } from "./pay";

export async function readBilling() {
  const a = await identity(prisma);
  check(a?.role === "Manager", "Manager access required.");
  return billingView(a.firm);
}
export async function billingAction(p: Record<string, string>) {
  try {
    const a = await identity(prisma);
    check(a?.role === "Manager", "Manager access required.");
    const firm = a.firm;
    // No checkout, card tokens, payment or recharge operations are accepted.
    const op = option(p.op, ["profile", "plan"]);
    const rev = number(p.rev);
    await prisma.$transaction(async (db) => {
      await db.$executeRaw`INSERT INTO loop_center.billing(firm) VALUES(${firm}) ON CONFLICT DO NOTHING`;
      const b = await account(db, firm);
      check(b.revision === rev, "Details changed. Refresh billing before retrying.");
      const profile = { ...b.profile };
      if (op === "profile") {
        for (const k of ["company", "email", "name", "line", "city", "state", "zip", "country"] as const)
          profile[k] = val(p[k], 160, true);
        check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email!), "Check billing email.");
        check(!Object.values(profile).some((x) => /(?:\d[ -]?){13,19}/.test(x)), "Do not enter card or bank numbers in your profile.");
      }
      const request = op === "plan" ? option(p.plan, plans) : b.requested;
      const n = await db.$executeRaw`UPDATE loop_center.billing
        SET profile=${JSON.stringify(profile)}::jsonb,auto_enabled=false,requested=${request},revision=revision+1,updated=now()
        WHERE firm=${firm} AND revision=${rev}`;
      check(n, "Refresh billing before retrying.");
      await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,detail)
        VALUES(${firm},${a.id},${"Billing " + op},${JSON.stringify({ request })}::jsonb)`;
    });
    return { message: op === "plan" ? "Plan request sent to EMG for review." : "QuickBooks billing profile saved." };
  } catch (e) {
    return { error: e instanceof Issue ? e.message : "Billing unavailable. Refresh and try again." };
  }
}
