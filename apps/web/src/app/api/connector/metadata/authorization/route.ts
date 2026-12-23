import { authorizationMetadata, connectConfig } from '../../../../../connector/config';
export const dynamic = 'force-dynamic';
export function GET() {
  const config = connectConfig();
  return config ? Response.json(authorizationMetadata(config), { headers: { 'Cache-Control': 'no-store' } }) : new Response(null, { status: 404 });
}
