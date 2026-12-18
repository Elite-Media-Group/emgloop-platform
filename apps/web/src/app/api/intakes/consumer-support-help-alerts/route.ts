import { timingSafeEqual } from 'node:crypto';
import { prisma } from '@emgloop/database';
import { sendWebsiteLeadAlert } from '../../../../lib/email/email-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const secret = process.env.LOOP_CSH_ALERT_JOB_SECRET ?? '';
  const supplied = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + secret);
  if (secret.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return new Response(null, { status: 403 });
  }

  const to = process.env.LOOP_CSH_LEAD_ALERT_TO?.trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return Response.json({ error: 'alert_recipient_unavailable' }, { status: 503 });
  }
  const property = await prisma.webProperty.findUnique({
    where: { primaryDomain: 'consumersupporthelp.com' },
    select: { organizationId: true },
  });
  if (!property) return Response.json({ error: 'property_unavailable' }, { status: 503 });

  const cutoff = new Date(Date.now() - 12 * 60 * 60 * 1000);
  const pending = {
    organizationId: property.organizationId,
    externalId: { startsWith: 'csh:pest-control:' },
    provider: 'website',
    kind: 'FORM_SUBMISSION' as const,
    metadata: { path: ['leadAlert'], equals: 'pending' },
  };
  const expired = await prisma.interaction.count({
    where: { ...pending, createdAt: { lt: cutoff } },
  });
  if (expired) console.warn('CSH lead alerts awaiting manual review', { count: expired });

  const rows = await prisma.interaction.findMany({
    where: { ...pending, createdAt: { gte: cutoff }, customerId: { not: null } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 20,
    select: { id: true, customerId: true, metadata: true },
  });

  const delivered = await Promise.all(rows.map(async ({ id, customerId, metadata }) => {
    if (!customerId || !metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
    try {
      await sendWebsiteLeadAlert({ to, customerId });
      await prisma.interaction.updateMany({
        where: { ...pending, id },
        data: { metadata: { ...metadata, leadAlert: 'sent' } },
      });
      return true;
    } catch {
      return false;
    }
  }));
  const sent = delivered.filter(Boolean).length;
  return Response.json({ sent, retry: rows.length - sent, review: expired }, { status: sent === rows.length ? 200 : 503 });
}
