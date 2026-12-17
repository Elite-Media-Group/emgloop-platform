"use server";
import { prisma } from "@emgloop/database";
import { identity } from "./server";
import { voiceAccess } from "./voice-access";
export async function registerTestPhone() {
  const user = await identity(prisma);
  return voiceAccess(user, process.env, Math.floor(Date.now() / 1000));
}
