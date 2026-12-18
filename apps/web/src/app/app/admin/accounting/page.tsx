import { requireWorkspacePermission } from "../../../../workspaces/guard";
import { access, view } from "./server";
import Dashboard from "./Dashboard";
import { centerReviews } from "./center-server";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Accounting | EMG Loop",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: { connection?: string };
}) {
  await requireWorkspacePermission("ADMIN", "intelligence", "view");
  const a = await access();
  return (
    <Dashboard
      data={await view(a)}
      center={await centerReviews(a.org).catch(()=>[])}
      connection={searchParams.connection || ""}
    />
  );
}
