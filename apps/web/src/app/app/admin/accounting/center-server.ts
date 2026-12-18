import "server-only";
import { prisma } from "@emgloop/database";
import type { DB } from "./server";
import type { CenterReview } from "./center-model";

// Staff-only, organization-scoped, verified provider-cost snapshot.
export async function centerReviews(org: string, db: DB = prisma): Promise<CenterReview[]> {
  const rows = await db.$queryRaw<CenterReview[]>`
    SELECT f.id firm, f.name, f.plan, f.seats, u.period, u.revision,
           f.revision "firmRevision", (u.data->>'voice')::float8 carrier,
           (u.data->>'grid')::float8 routing
    FROM loop_center.firms f
    JOIN (
      SELECT DISTINCT ON (firm,period) firm,period,revision,data
      FROM loop_center.usage ORDER BY firm,period,revision DESC
    ) u ON u.firm=f.id
    WHERE f.org=${org} AND u.data->>'verified'='true'
      AND u.period ~ '^[0-9]{4}-[0-9]{2}$'
    ORDER BY u.period DESC,f.name LIMIT 300`;
  return rows.filter(x=>Number.isFinite(x.carrier) && x.carrier>=0 && Number.isFinite(x.routing) && x.routing>=0);
}
