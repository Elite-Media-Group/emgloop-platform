// Retired sandbox payment endpoint. Contact Center billing is QuickBooks only.
export const dynamic = "force-dynamic";
export async function POST() {
  return new Response(null, { status: 410 });
}
