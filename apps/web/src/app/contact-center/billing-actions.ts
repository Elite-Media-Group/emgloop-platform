"use server";
import { prisma } from "@emgloop/database";
import { identity } from "./server";
import {
  check,
  val,
  number,
  option,
  plans,
  estimate,
  blankUsage,
  Issue,
} from "./domain";
import { account, billingView, stripe, origin, sandbox } from "./pay";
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
    const op = option(p.op, [
      "profile",
      "settings",
      "plan",
      "fund",
      "card",
      "subscribe",
      "portal",
      "default",
    ]);
    await prisma.$executeRaw`INSERT INTO loop_center.billing(firm) VALUES(${firm}) ON CONFLICT DO NOTHING`;
    const b = await account(prisma, firm);
    const rev = number(p.rev);
    check(
      b.revision === rev,
      "Details changed. Refresh billing before retrying.",
    );
    if (["profile", "settings", "plan"].includes(op)) {
      const profile = { ...b.profile };
      if (op === "profile") {
        for (const k of [
          "company",
          "email",
          "name",
          "line",
          "city",
          "state",
          "zip",
          "country",
        ] as const)
          profile[k] = val(p[k], 160, true);
        check(
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email!),
          "Check billing email.",
        );
        check(
          !Object.values(profile).some((x) => /(?:\d[ -]?){13,19}/.test(x)),
          "Do not enter card or bank numbers in your profile.",
        );
      }
      const enabled = op === "settings" ? p.auto === "yes" : b.auto_enabled;
      const min =
        op === "settings"
          ? Math.round(number(p.threshold, 10000) * 100)
          : b.threshold;
      const add =
        op === "settings"
          ? Math.round(number(p.amount, 10000) * 100)
          : b.amount;
      check(
        add >= 1000 && min > 0,
        "Use a positive threshold and a recharge of $10 or more.",
      );
      if (op === "settings" && enabled) {
        check(
          sandbox() && b.customer && p.consent === "yes",
          "Connect a default payment method and confirm authorization.",
        );
        const c = await stripe<{
          invoice_settings: { default_payment_method: string | null };
        }>("customers/" + b.customer);
        check(
          c.invoice_settings.default_payment_method,
          "Choose a default card first.",
        );
      }
      const request = op === "plan" ? option(p.plan, plans) : b.requested;
      await prisma.$transaction(async (db) => {
        const n =
          await db.$executeRaw`UPDATE loop_center.billing SET profile=${JSON.stringify(profile)}::jsonb,auto_enabled=${enabled},threshold=${min},amount=${add},requested=${request},revision=revision+1,updated=now() WHERE firm=${firm} AND revision=${rev}`;
        check(n, "Refresh billing before retrying.");
        await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,detail) VALUES(${firm},${a.id},${"Billing " + op},${JSON.stringify({ enabled, min, add, request })}::jsonb)`;
      });
      return {
        message:
          op === "plan"
            ? "Plan request sent to the staff console."
            : "Billing preferences saved.",
      };
    }
    check(
      sandbox() && b.profile.email,
      "Save your billing profile and connect billing first.",
    );
    let customer = b.customer;
    if (!customer) {
      const c = await stripe<{ id: string }>(
        "customers",
        {
          email: b.profile.email,
          name: b.profile.company!,
          "metadata[firm]": firm,
        },
        "center-customer-" + firm,
      );
      customer = c.id;
      await prisma.$executeRaw`UPDATE loop_center.billing SET customer=${customer} WHERE firm=${firm} AND customer IS NULL`;
    }
    const back = origin + "/contact-center#billing";
    if (op === "default") {
      check(/^pm_[A-Za-z0-9]+$/.test(p.method || ""), "Invalid card.");
      const method = await stripe<{ customer: string }>(
        "payment_methods/" + p.method,
      );
      check(method.customer === customer, "Card unavailable.");
      await stripe("customers/" + customer, {
        "invoice_settings[default_payment_method]": p.method!,
      });
      return { message: "Default card saved." };
    }
    const out: Record<string, string> = {
      customer,
      success_url: back,
      cancel_url: back,
      "metadata[firm]": firm,
      "metadata[loop_center]": op,
    };
    if (op === "portal") {
      const r = await stripe<{ url: string }>("billing_portal/sessions", {
        customer,
        return_url: back,
      });
      return { url: r.url };
    }
    if (op === "card") {
      out.mode = "setup";
      out.currency = "usd";
      out["payment_method_types[0]"] = "card";
    } else {
      const [f] = await prisma.$queryRaw<
        { plan: (typeof plans)[number]; seats: number }[]
      >`SELECT plan,seats FROM loop_center.firms WHERE id=${firm}`;
      check(f, "Company unavailable.");
      const monthly = op === "subscribe";
      if (monthly) check(!b.subscription, "A subscription already exists.");
      const amount = monthly
        ? estimate(
            {
              id: firm,
              name: "",
              status: "Active",
              trial: null,
              revision: 1,
              settings: {},
              vertical: "General",
              ...f,
            },
            blankUsage,
          ).base * 100
        : Math.round(number(p.dollars, 10000) * 100);
      check(amount >= 1000, "Add at least $10.");
      Object.assign(out, {
        mode: monthly ? "subscription" : "payment",
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][unit_amount]": String(amount),
        "line_items[0][price_data][product_data][name]": monthly
          ? "Loop " + f.plan + " monthly plan"
          : "Loop usage balance",
      });
      if (monthly)
        out["line_items[0][price_data][recurring][interval]"] = "month";
    }
    const r = await stripe<{ url: string }>(
      "checkout/sessions",
      out,
      op === "subscribe" ? "center-sub-" + firm + "-" + rev : undefined,
    );
    return { url: r.url };
  } catch (e) {
    return {
      error:
        e instanceof Issue
          ? e.message
          : "Billing unavailable. Refresh and try again.",
    };
  }
}
