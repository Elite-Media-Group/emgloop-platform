import { timingSafeEqual } from 'node:crypto';
import { prisma } from '@emgloop/database';
import { sendOwnedMediaLeadAlert } from '../../../../lib/email/email-service';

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
  const results = await Promise.all(([
    ['careinmycity.com', 'New CareInMyCity care request'],
    ['petsinmycity.com', 'New PetsInMyCity vet request'],
  ] as const).map(([domain, subject]) => deliver(domain, subject, to)));
  const totals = results.reduce((sum, row) => ({ sent: sum.sent + row.sent,
    retry: sum.retry + row.retry, review: sum.review + row.review }), { sent: 0, retry: 0, review: 0 });
  return Response.json(totals, { status: totals.retry ? 503 : 200 });
}

async function deliver(domain: string, subject: string, to: string) {
  const property = await prisma.webProperty.findUnique({
    where: { primaryDomain: domain }, select: { organizationId: true },
  });
  if (!property) return { sent: 0, retry: 0, review: 0 };

  const cutoff = new Date(Date.now() - 12 * 60 * 60 * 1000);
  const pending = {
    organizationId: property.organizationId,
    externalId: { startsWith: 'web-form:' + domain + ':' },
    provider: 'website',
    kind: 'FORM_SUBMISSION' as const,
    metadata: { path: ['leadAlert'], equals: 'pending' },
  };
  const expired = await prisma.interaction.count({
    where: { ...pending, createdAt: { lt: cutoff } },
  });
  if (expired) console.warn('Owned media lead alerts awaiting manual review', { count: expired });

  const rows = await prisma.interaction.findMany({
    where: { ...pending, createdAt: { gte: cutoff }, customerId: { not: null } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 20,
    select: { id: true, customerId: true, metadata: true },
  });

  const delivered = await Promise.all(rows.map(async ({ id, customerId, metadata }) => {
    if (!customerId || !metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return false;
    try {
      await sendOwnedMediaLeadAlert({ to, customerId, subject });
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
  return { sent, retry: rows.length - sent, review: expired };
}
