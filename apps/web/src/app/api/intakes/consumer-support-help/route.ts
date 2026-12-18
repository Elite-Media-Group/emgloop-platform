import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from '@emgloop/database';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const secret = process.env.LOOP_CSH_LEAD_SECRET;
  if (!secret) return reply(503, { error: 'intake_unavailable' });
  const signature = request.headers.get('x-loop-lead-signature') ?? '';
  const timestamp = request.headers.get('x-loop-lead-timestamp') ?? '';
  if (!/^[a-f0-9]{64}$/.test(signature) || !/^\d{10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
    return reply(401, { error: 'unauthorized' });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 4096) return reply(413, { error: 'payload_too_large' });
  const expected = createHmac('sha256', secret).update(timestamp + '.' + raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
    return reply(401, { error: 'unauthorized' });
  }

  let input: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    input = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'invalid_submission' });
  }
  const stringField = (key: string) => typeof input[key] === 'string' ? input[key].trim() : '';
  const submissionId = stringField('submissionId');
  const name = stringField('name');
  const phone = stringField('phone');
  const zip = stringField('zip');
  const state = stringField('state');
  const landingPath = stringField('landingPath');
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionId) ||
      !name || name.length > 100 || !/^\+1[2-9]\d{9}$/.test(phone) ||
      !/^\d{5}$/.test(zip) || !/^[A-Z]{2}$/.test(state) || input.consent !== true ||
      !/^\/pest-control(?:\.html|\/(?:[a-z0-9-]+\/)*)?$/.test(landingPath) ||
      landingPath.length > 240) {
    return reply(400, { error: 'invalid_submission' });
  }

  const property = await prisma.webProperty.findUnique({
    where: { primaryDomain: 'consumersupporthelp.com' },
    select: { organizationId: true, lifecycle: true },
  });
  if (!property || property.lifecycle !== 'LIVE') return reply(503, { error: 'intake_unavailable' });

  const organizationId = property.organizationId;
  const externalId = 'csh:pest-control:' + submissionId.toLowerCase();
  try {
    await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          organizationId, externalId, firstName: name, phone,
          metadata: { createdFrom: 'website' },
        },
      });
      await tx.interaction.create({
        data: {
          organizationId, customerId: customer.id, externalId,
          provider: 'website', channel: 'OTHER', kind: 'FORM_SUBMISSION', direction: 'INBOUND',
          summary: 'Consumer Support Help pest control inquiry',
          metadata: { landingPath, service: 'pest-control', zip, state, consent: true, leadAlert: 'pending' },
        },
      });
    });
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'P2002')) {
      return reply(503, { error: 'intake_unavailable' });
    }
    const original = await prisma.customer.findUnique({
      where: { organizationId_externalId: { organizationId, externalId } },
      select: { firstName: true, phone: true, interactions: { where: { externalId }, select: { metadata: true }, take: 1 } },
    });
    const metadata = original?.interactions[0]?.metadata;
    if (original?.firstName !== name || original?.phone !== phone || !metadata ||
        typeof metadata !== 'object' || Array.isArray(metadata) ||
        metadata.landingPath !== landingPath || metadata.zip !== zip || metadata.state !== state) {
      return reply(409, { error: 'submission_conflict' });
    }
  }

  return reply(200, { accepted: true });
}
