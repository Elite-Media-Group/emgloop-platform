import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { portal, cookie } from "./server";
import Workspace from "./workspace";
import Login from "./login";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Loop | Contact center",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const data = await portal();
  if (!data) return <Login />;
  const token = cookies().get(cookie)?.value;
  const recoveryKey =
    token && data.voicePilot
      ? createHmac("sha256", token)
          .update("agent-draft-v1:" + data.firm.id + ":" + data.me)
          .digest("base64")
      : undefined;
  return <Workspace initial={data} recoveryKey={recoveryKey} />;
}
