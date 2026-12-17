import { requireWorkspace } from "../../../../../workspaces/guard";
import { redirect } from "next/navigation";
export default async function Page() {
  await requireWorkspace("ADMIN");
  redirect("/contact-center/practice");
}
