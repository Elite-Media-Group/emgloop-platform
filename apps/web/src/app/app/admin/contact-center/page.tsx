import { requireWorkspacePermission } from "../../../../workspaces/guard";
import { prisma } from "@emgloop/database";
import { staff, firms, period } from "../../../contact-center/server";
import Console from "../../../contact-center/admin/console";
export const dynamic = "force-dynamic";
export default async function Page() {
  await requireWorkspacePermission("ADMIN", "intelligence", "view");
  const s = await staff();
  const accounts = await firms(prisma, s.organizationId);
  const history = await prisma.$queryRaw<
    { name: string; kind: string; at: string }[]
  >`SELECT f.name,e.kind,to_char(e.logged AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM loop_center.events e JOIN loop_center.firms f ON f.id=e.firm WHERE f.org=${s.organizationId} AND e.item IS NULL ORDER BY e.id DESC LIMIT 50`;
  return (
    <Console
      accounts={accounts}
      history={history}
      period={period()}
      user={s.name}
    />
  );
}
