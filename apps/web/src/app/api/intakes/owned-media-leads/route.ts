import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from '@emgloop/database';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const sites = {
  'careinmycity.com': { secret: 'LOOP_CARE_LEAD_SECRET', label: 'CareInMyCity care inquiry' },
  'petsinmycity.com': { secret: 'LOOP_PETS_LEAD_SECRET', label: 'PetsInMyCity vet inquiry' },
} as const;
const careTypes = new Set(['assisted-living', 'elder-law', 'final-expense-support', 'home-care', 'memory-care', 'respite-care', 'ssdi']);
const timelines = new Set(['', 'As soon as possible', 'This week', 'This month', 'Just researching']);
const pets = new Set(['dog', 'cat', 'other']);
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const site = request.headers.get('x-loop-lead-site') ?? '';
  if (!Object.hasOwn(sites, site)) return reply(401, { error: 'unauthorized' });
  const config = sites[site as keyof typeof sites];
  const secret = process.env[config.secret];
  if (!secret) return reply(503, { error: 'intake_unavailable' });

  const signature = request.headers.get('x-loop-lead-signature') ?? '';
  const timestamp = request.headers.get('x-loop-lead-timestamp') ?? '';
  if (!/^[a-f0-9]{64}$/.test(signature) || !/^\d{10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return reply(401, { error: 'unauthorized' });

  const raw = await request.text();
  if (Buffer.byteLength(raw) > 4096) return reply(413, { error: 'payload_too_large' });
  const expected = createHmac('sha256', secret).update(site + '.' + timestamp + '.' + raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return reply(401, { error: 'unauthorized' });

  let input: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    input = parsed as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'invalid_submission' });
  }

  const field = (key: string) => typeof input[key] === 'string' ? input[key].trim() : '';
  const name = field('name');
  const phone = field('phone');
  const email = field('email').toLowerCase();
  const submissionId = field('submissionId');
  const landingPath = field('landingPath');
  const isPets = site === 'petsinmycity.com';
  const service = isPets ? 'vet' : field('service');
  const zip = field('zip');
  const pet = field('pet');
  const timeline = field('timeline');
  const area = field('area');
  const state = field('state');
  const phoneValid = /^\+[1-9]\d{9,14}$/.test(phone);
  const emailValid = email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!idPattern.test(submissionId) || name.length < 2 || name.length > 100 || input.consent !== true ||
      !/^\/(?:[a-z0-9-]+\/)*[a-z0-9.-]*$/i.test(landingPath) || landingPath.length > 240 ||
      (phone && !phoneValid) || (email && !emailValid) || (!phoneValid && !emailValid) ||
      (isPets ? (!phoneValid || !/^\d{5}$/.test(zip) || !pets.has(pet)) :
        (!careTypes.has(service) || !timelines.has(timeline) ||
          !/^[a-z0-9-]{0,80}$/.test(area) || !/^[a-z-]{0,40}$/.test(state)))) {
    return reply(400, { error: 'invalid_submission' });
  }

  const property = await prisma.webProperty.findUnique({
    where: { primaryDomain: site }, select: { organizationId: true, lifecycle: true },
  });
  if (!property || property.lifecycle !== 'LIVE') return reply(503, { error: 'intake_unavailable' });
  const organizationId = property.organizationId;
  const externalId = 'web-form:' + site + ':' + submissionId.toLowerCase();
  const details = isPets
    ? { landingPath, service, zip, pet, consent: true }
    : { landingPath, service, area, state, timeline, consent: true };
  // Persist the task and its notification marker in the same transaction.
  try {
    await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: { organizationId, externalId, firstName: name, phone: phone || null,
          email: email || null, metadata: { createdFrom: 'website' } },
      });
      await tx.interaction.create({
        data: { organizationId, customerId: customer.id, externalId, provider: 'website', channel: 'OTHER',
          kind: 'FORM_SUBMISSION', direction: 'INBOUND', summary: config.label,
          metadata: { ...details, leadAlert: 'pending' } },
      });
    });
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'P2002')) {
      return reply(503, { error: 'intake_unavailable' });
    }
    const original = await prisma.customer.findUnique({
      where: { organizationId_externalId: { organizationId, externalId } },
      select: { firstName: true, phone: true, email: true,
        interactions: { where: { externalId }, select: { metadata: true }, take: 1 } },
    });
    const metadata = original?.interactions[0]?.metadata;
    if (original?.firstName !== name || original?.phone !== (phone || null) || original?.email !== (email || null) ||
        !metadata || typeof metadata !== 'object' || Array.isArray(metadata) ||
        !Object.entries(details).every(([key, value]) => metadata[key] === value)) {
      return reply(409, { error: 'submission_conflict' });
    }
  }
  return reply(200, { accepted: true });
}
