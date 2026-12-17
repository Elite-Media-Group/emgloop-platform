import { prisma } from "@emgloop/database";
import { randomUUID } from "node:crypto";
import { identity } from "../server";
import { validDocument } from "../file-policy";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
export async function POST(req: Request) {
  const url = new URL(req.url);
  const company = url.searchParams.get("item") === "company",
    folder = url.searchParams.get("folder") || "",
    item = company ? null : url.searchParams.get("item"),
    op = url.searchParams.get("op"),
    id = url.searchParams.get("id") || "";
  const fail = (status = 403) => new Response(null, { status, headers });
  if (
    req.headers.get("x-loop-document") !== "1" ||
    (!company && !item) ||
    !["list", "upload", "download"].includes(op || "") ||
    Number(req.headers.get("content-length")) > 2097152
  )
    return fail();
  try {
    const actor = await identity(prisma);
    if (!actor || !["Manager", "Agent"].includes(actor.role)) return fail();
    const name = decodeURIComponent(req.headers.get("x-file-name") || "");
    const bytes =
      op === "upload" ? Buffer.from(await req.arrayBuffer()) : Buffer.alloc(0);
    if (op === "upload" && !validDocument(name, bytes)) return fail(400);
    return await prisma.$transaction(async (db) => {
      const firm = actor.firm;
      if (company) {
        if (
          op === "upload" &&
          (actor.role !== "Manager" ||
            ![
              "Criteria",
              "Scripts",
              "Blank retainers",
              "Policies",
              "Other",
            ].includes(folder))
        )
          return fail();
        await db.$queryRaw`SELECT id FROM loop_center.firms WHERE id=${firm} FOR UPDATE`;
      } else {
        const [row] = await db.$queryRaw<
          { id: string }[]
        >`SELECT id FROM loop_center.records WHERE firm=${firm} AND id=${item} AND (owner IS NULL OR owner=${actor.id} OR ${actor.role === "Manager"}) AND (data->>'archived') IS DISTINCT FROM 'true' FOR UPDATE`;
        if (!row) return fail();
        if (op === "upload" && folder !== "General") {
          const [event] = await db.$queryRaw<
            { id: string }[]
          >`SELECT id::text FROM loop_center.events WHERE firm=${firm} AND item=${item} AND id::text=${folder} AND (kind='Intake saved' OR (kind='Call logged' AND detail ? 'intake'))`;
          if (!event) return fail();
        }
      }
      if (op === "download") {
        const [file] = await db.$queryRaw<
          { name: string; body: Uint8Array }[]
        >`SELECT name,body FROM loop_center.contact_files WHERE firm=${firm} AND item IS NOT DISTINCT FROM ${item}::text AND id::text=${id}`;
        if (!file) return fail();
        await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,item,detail) VALUES(${firm},${actor.id},'File downloaded',${item},${JSON.stringify({ file: id })}::jsonb)`;
        return new Response(new Uint8Array(file.body), {
          headers: {
            ...headers,
            "Content-Type": "application/octet-stream",
            "Content-Disposition": 'attachment; filename="' + file.name + '"',
          },
        });
      }
      const rows = await db.$queryRaw<
        { id: string; name: string; folder: string }[]
      >`SELECT id::text,name,folder FROM loop_center.contact_files WHERE firm=${firm} AND item IS NOT DISTINCT FROM ${item}::text ORDER BY created DESC`;
      if (op === "upload") {
        if (rows.length >= 25) return fail(409);
        const key = randomUUID();
        await db.$executeRaw`INSERT INTO loop_center.contact_files(id,firm,item,actor,name,body,folder) VALUES(${key}::uuid,${firm},${item},${actor.id},${name},${bytes},${folder})`;
        await db.$executeRaw`INSERT INTO loop_center.events(firm,actor,kind,item,detail) VALUES(${firm},${actor.id},'File uploaded',${item},${JSON.stringify({ file: key })}::jsonb)`;
        rows.unshift({ id: key, name, folder });
      }
      return Response.json(rows, { headers });
    });
  } catch {
    return fail(500);
  }
}
