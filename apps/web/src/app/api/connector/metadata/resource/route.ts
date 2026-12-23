import { connectConfig, resourceMetadata } from '../../../../../connector/config';
export const dynamic = 'force-dynamic';
export function GET() {
  const config = connectConfig();
  return config ? Response.json(resourceMetadata(config), { headers: { 'Cache-Control': 'no-store' } }) : new Response(null, { status: 404 });
}
