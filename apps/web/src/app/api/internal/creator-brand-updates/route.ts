import { readConnectionWorkerEndpoint } from '../../../../connections/connection-environment';
import { NextResponse } from 'next/server';
import { verifyWorkerRequest, WORKER_SIGNATURE_HEADER, WORKER_TIMESTAMP_HEADER } from '@emgloop/shared';
import { creatorMailService, creatorMailSharingEnabled, managedCreatorMailService, managedCreatorMailRepository, creatorRelationshipService } from '../../../../creator/creator-mail-runtime';
import { createCreatorMailSchedule } from '../../../../creator/creator-mail-schedule';
const schedule = createCreatorMailSchedule();
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  const body = await request.text();
  const expected = readConnectionWorkerEndpoint()?.secret;
  if (body !== '{"purpose":"creator-brand-updates","version":1}' || !expected || !verifyWorkerRequest(expected, { body, signature: request.headers.get(WORKER_SIGNATURE_HEADER), timestamp: request.headers.get(WORKER_TIMESTAMP_HEADER), toleranceMs: 60_000 })) return NextResponse.json({ ok: false }, { status: 401 });
  if (!creatorMailSharingEnabled()) return NextResponse.json({ ok: true, enabled: false });
  try {
    if (!await schedule.maintenance(async () => {
      const repo = managedCreatorMailRepository();
      if (!await repo.ready()) return false;
      const now = new Date();
      await repo.resumeAfterBudgetChange(now);
      await repo.morningRefresh(now);
      await repo.periodicRefresh(now);
      return true;
    })) return NextResponse.json({ ok: true, enabled: false, reason: 'MIGRATION_REQUIRED' });
    const synthesize = () => schedule.synthesis(() => creatorRelationshipService().pass());
    // Alternate capture and relationship work so neither can starve the other.
    const synthesisTurn = Math.floor(Date.now() / 60_000) % 2 === 0;
    if (synthesisTurn) {
      const synthesis = await synthesize();
      if (Object.keys(synthesis).length) return NextResponse.json({ ok: true, outcomes: synthesis });
    }
    const explicit = await creatorMailService().pass(1);
    if (Object.keys(explicit).length) return NextResponse.json({ ok: true, outcomes: explicit });
    const managed = await managedCreatorMailService().pass();
    // Return actual outcomes only. A legacy host may stop until its next scheduled tick;
    // never manufacture a zero-valued continuation marker that triggers repeated scans.
    const outcomes = Object.keys(managed).length ? managed : await synthesize();
    return NextResponse.json({ ok: true, outcomes });
  }
  catch { return NextResponse.json({ ok: false, failure: 'PASS_FAILED' }, { status: 503 }); }
}
