"use server";
import { prisma } from "@emgloop/database";
import { randomUUID } from "node:crypto";
import { identity } from "./server";
import { secureUrl } from "./link-policy";
export async function teamLinks(op: string = "list", label = "", url = "") {
  const u = await identity(prisma);
  if (
    !u ||
    !["Manager", "Agent"].includes(u.role) ||
    (op !== "list" && u.role !== "Manager")
  )
    throw Error();
  if (op === "add") {
    if (!label.trim() || label.length > 70 || !secureUrl(url)) throw Error();
    await prisma.$executeRaw`INSERT INTO loop_center.document_links(id,firm,actor,label,url) VALUES(${randomUUID()}::uuid,${u.firm},${u.id},${label.trim()},${secureUrl(url)})`;
  } else if (op === "remove") {
    await prisma.$executeRaw`UPDATE loop_center.document_links SET retired=now() WHERE firm=${u.firm} AND id::text=${label} AND retired IS NULL`;
  }
  return prisma.$queryRaw<
    { label: string; id: string; url: string }[]
  >`SELECT label,id::text,url FROM loop_center.document_links WHERE firm=${u.firm} AND retired IS NULL ORDER BY label`;
}
