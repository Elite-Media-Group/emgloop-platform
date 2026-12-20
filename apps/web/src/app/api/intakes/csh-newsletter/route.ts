import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let client: PrismaClient | undefined;
function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const secret = process.env.LOOP_CSH_NEWSLETTER_SIGNUP_SECRET;
  const databaseUrl = process.env.LOOP_CSH_NEWSLETTER_DATABASE_URL;
  if (!secret || !databaseUrl) return reply(503, { error: 'signup_unavailable' });

  const stamp = request.headers.get('x-loop-signup-timestamp') ?? '';
  const signature = request.headers.get('x-loop-signup-signature') ?? '';
  if (!/^\d{10}$/.test(stamp) || !/^[a-f0-9]{64}$/.test(signature) ||
      Math.abs(Date.now() / 1000 - Number(stamp)) > 300) return reply(401, { error: 'unauthorized' });

  if (Number(request.headers.get('content-length')) > 2048) return reply(413, { error: 'invalid_signup' });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, { error: 'invalid_signup' });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 2048) return reply(413, { error: 'invalid_signup' });
  const expected = createHmac('sha256', secret).update(stamp + '.' + raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return reply(401, { error: 'unauthorized' });

  let body: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    body = value as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'invalid_signup' });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const sourcePath = typeof body.sourcePath === 'string' ? body.sourcePath : '';
  if (body.consent !== true || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      sourcePath !== '/') {
    return reply(400, { error: 'invalid_signup' });
  }

  try {
    client ??= new PrismaClient({ datasourceUrl: databaseUrl, log: [] });
    const [result] = await client.$queryRaw<{ subscribed: boolean }[]>`
      SELECT csh_newsletter.opt_in(${email}::text, ${sourcePath}::text) AS subscribed
    `;
    if (result?.subscribed !== true) return reply(409, { error: 'signup_unavailable' });
    return reply(200, { accepted: true });
  } catch {
    // Neither contact info nor database connection details belong in web logs.
    console.warn('CSH_NEWSLETTER_WRITE_FAILED');
    return reply(503, { error: 'signup_unavailable' });
  }
}
