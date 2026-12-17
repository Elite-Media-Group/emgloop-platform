import { requireWorkspace } from "../../../../workspaces/guard";
import { access, view } from "./server";
import Dashboard from "./Dashboard";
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
  await requireWorkspace("ADMIN");
  const a = await access();
  return (
    <Dashboard
      data={await view(a)}
      connection={searchParams.connection || ""}
    />
  );
}
