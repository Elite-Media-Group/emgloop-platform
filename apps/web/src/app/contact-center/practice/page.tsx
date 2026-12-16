import { staff } from "../server";
import { practice } from "./data";
import Workspace from "../workspace";
export const dynamic = "force-dynamic";
export default async function Page() {
  await staff();
  return <Workspace initial={practice()} />;
}
