import { requireWorkspace } from "../../../../../workspaces/guard";
import { staff } from "../../../../contact-center/server";
import { practice } from "../../../../contact-center/practice/data";
import Workspace from "../../../../contact-center/workspace";
export const dynamic = "force-dynamic";
export default async function Page() {
  await requireWorkspace("ADMIN");
  await staff();
  return <Workspace initial={practice()} />;
}
