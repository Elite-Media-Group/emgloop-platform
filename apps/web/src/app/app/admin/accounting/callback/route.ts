import { NextResponse } from "next/server";
import { prisma } from "@emgloop/database";
import { access, digest, exchange, home, callback, seal, log } from "../server";
import { cookies } from "next/headers";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const a = await access(true),
    q = new URL(req.url).searchParams;
  const state = q.get("state"),
    code = q.get("code");
  const out = (ok: boolean) => {
    const res = NextResponse.redirect(
      home + "?connection=" + (ok ? "linked" : "failed"),
    );
    res.cookies.delete("loop_qbo_state");
    res.headers.set("Referrer-Policy", "no-referrer");
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
  if (
    !state ||
    !code ||
    state !== cookies().get("loop_qbo_state")?.value ||
    q.get("realmId") !== a.realm ||
    new URL(req.url).origin !== new URL(home).origin
  )
    return out(false);
  try {
    const n =
      await prisma.$executeRaw`UPDATE loop_books.account SET nonce_hash=NULL WHERE org=${a.org} AND owner_id=${a.owner_id} AND nonce_hash=${digest(state)} AND nonce_until>now()`;
    if (!n) return out(false);
    const t = await exchange({
      grant_type: "authorization_code",
      code,
      redirect_uri: callback,
    });
    await prisma.$transaction(async (db) => {
      await db.$executeRaw`UPDATE loop_books.account SET token_box=${seal(a, t)} WHERE org=${a.org} AND owner_id=${a.owner_id}`;
      await log(db, a, "Authorized QuickBooks Online");
    });
    return out(true);
  } catch {
    return out(false);
  }
}
