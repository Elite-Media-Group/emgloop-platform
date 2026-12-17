import { redirect } from "next/navigation";
import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { portal, cookie } from "./server";
import Workspace from "./workspace";
import Login from "./login";
export default async function entry(path: "agent" | "client" | "home") {
  const data = await portal();
  if (!data) return <Login agent={path === "agent"} />;
  const role = data.members.find((m) => m.id === data.me)?.role;
  const target = role === "Agent" ? "agent" : "client";
  if (path !== target) redirect("/contact-center/" + target);
  const token = cookies().get(cookie)?.value;
  const recoveryKey =
    token && data.voicePilot
      ? createHmac("sha256", token)
          .update("agent-draft-v1:" + data.firm.id + ":" + data.me)
          .digest("base64")
      : undefined;
  return <Workspace initial={data} recoveryKey={recoveryKey} />;
}
