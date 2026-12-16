import { portal } from "./server";
import Workspace from "./workspace";
import Login from "./login";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Loop | Contact center",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const data = await portal();
  return data ? <Workspace initial={data} /> : <Login />;
}
