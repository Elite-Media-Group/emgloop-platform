import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSession, type AuthSession } from '../../auth/auth';
import { LOOP_HOME, loginPathFor } from '../../auth/landing';
import WorkspaceShell from '../../workspaces/WorkspaceShell';
import type { NavGroup } from '../../workspaces/config';
import { WorkspaceLoading } from '../../workspaces/WorkspaceLoading';
import { resolveWorkspaceRole } from '../../workspaces/role-router';
import { AdminHome } from './_home/admin-home';
import { ModuleHome } from './_home/module-home';
import { loadYourDay } from '../../daily-loop/your-day';
import { loadMailDashboard } from '../../daily-loop/mail-dashboard';
import { loadNeedsYou } from '../../daily-loop/needs-you';
import { loadMyQueueForHome } from './employee/work/work-data';
import { readerTimeZone } from '../../daily-loop/reader-zone';
import { createTimeView, resolveDisplayTimeZone } from '@emgloop/shared';
import { settle } from './_home/settle';
import { loadFrontDoor } from './_home/front-door-data';
import { creatorSeatOf } from '../../creator/creator-runtime';
import { CreatorHome } from '../../creator/creator-home';
import { promoteOriginFrom } from '../../work/promote-origin';
import { loadPromoteView } from '../../work/promote';
import { PromotePanel, promoteRefusalWords } from '../../work/promote-panel';
import { StoredDataRefresh } from '../../time/StoredDataRefresh';
import { HomeDataRefresh } from '../../time/HomeDataRefresh';
import { StateBlock } from './_loop-os/record';

// Loop Home — the first destination after sign-in, for every role.
//
// It renders here rather than redirecting to a role-specific URL, inside the one
// Loop shell. What the home shows follows authority, never a different address:
// Owner, Admin and Manager see the executive briefing (which enforces that authority
// itself); everyone else sees their own briefing and the areas of Loop they can open.
//
// YOUR DAY, YOUR MAIL AND NEEDS YOU ARE THE VIEWER'S OWN, FOR BOTH BRIEFING HOMES. The principal comes
// from the session, and no role widens it. Each is loaded ONCE by the page-owned read, and handed to the Home that uses it.
//
// EVERY SOURCE LOADS ON ITS OWN. A calendar or mailbox that cannot be read makes its
// own line say so; it never takes Home down with it. (A Home that read one missing
// table directly was a production outage on 2026-09-18.)
//
// THE FRONT DOOR'S ADDITIVE READS (a person's own chats, the intake counts) are
// gated by the navigation the person was offered and made here for the module Home; the
// executive Home makes its own, with the organization-wide ones, after stating its authority.

export const dynamic = 'force-dynamic';

/**
 * How many of the viewer's own open "needs you" items Home reads: all of them the loader will hold
 * (it scans at most 200), so the Chats figure and the briefing count conversations, not a cut-off
 * page. Home still SHOWS three and folds the rest.
 */
const HOME_NEEDS_YOU_LIMIT = 200;

export default async function LoopHome({ searchParams }: { searchParams?: Record<string, string | string[] | undefined> }) {
  const session = await getSession();
  if (!session) redirect(loginPathFor(LOOP_HOME));

  return (
    <WorkspaceShell session={session}>
      {(groups) => (
        <Suspense fallback={<WorkspaceLoading label="Loading your Home…" />}>
          <HomeContent session={session} groups={groups} searchParams={searchParams} />
        </Suspense>
      )}
    </WorkspaceShell>
  );
}

async function HomeContent({ session, groups, searchParams }: {
  session: AuthSession;
  groups: readonly NavGroup[];
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const started = performance.now();
  const role = resolveWorkspaceRole(session);
  // A CREATOR login with a creator profile bound to it gets the creator's Home (Creator Hub,
  // 2026-09-22). A CREATOR login with no profile is not a creator yet and sees the module Home.
  const creatorSeat = await creatorSeatOf(session);
  const principal = { organizationId: session.organizationId, userId: session.userId };
  const zone = resolveDisplayTimeZone({ preference: null, device: readerTimeZone() });

  // The first response is a read of stored data only. A visible, hydrated Home can then
  // refresh the viewer's sources on their existing schedules, without holding up sign-in.
  // The employee seat also reads its own work queue -- the same guarded read its My Work page
  // makes -- so Home can say what is due today. No other seat reads it (an Owner's work arrives
  // through the executive Home's dashboard; a read-only seat has no queue).
  const timedRead = async <T,>(route: string, read: () => Promise<T>) => {
    const sourceStarted = performance.now();
    try {
      return await settle(read);
    } finally {
      console.info('loop-performance', { route, elapsedMs: Math.round(performance.now() - sourceStarted) });
    }
  };
  const readPersonal = async () => {
    const [dayResult, mailResult, needsYouResult, queueResult] = await Promise.all([
      timedRead('home-calendar-stored', () => loadYourDay(principal, { allowRefresh: false })),
      timedRead('home-mail-stored', () => loadMailDashboard(principal, { timeZone: zone.timeZone, allowRefresh: false, refreshAttention: false })),
      timedRead('home-needs-you', () => loadNeedsYou(principal, HOME_NEEDS_YOU_LIMIT)),
      role === 'EMPLOYEE' ? timedRead('home-queue', () => loadMyQueueForHome()) : Promise.resolve(null),
    ]);
    const day = dayResult.ok ? dayResult.value : null;
    const mail = mailResult.ok ? mailResult.value : null;
    const needsYou = needsYouResult.ok ? needsYouResult.value : [];
    const queue = queueResult?.ok ? queueResult.value.rows : [];
    console.info('loop-performance', { route: 'home-personal', elapsedMs: Math.round(performance.now() - started) });
    return { day, dayFailed: !dayResult.ok, mail, mailFailed: !mailResult.ok, needsYou, queue };
  };
  const time = createTimeView(zone, new Date());

  // PROMOTE TO WORK from Home (Loop Intelligence): a person's own private situation has no page of its own,
  // so its confirmation renders here, re-resolved inside the signed session's scope by the one service.
  const param = (k: string) => {
    const v = searchParams?.[k];
    return typeof v === 'string' ? v : null;
  };
  const promoteOrigin = creatorSeat ? null : promoteOriginFrom(param);
  const promoteView = promoteOrigin ? await loadPromoteView(session, promoteOrigin) : null;
  const promoteRefused = promoteRefusalWords(param('promoteResult'));

  // A bound creator seat has its own Home and does not render the personal briefing.
  // The executive component starts the same personal read only after its own
  // guard, concurrently with its organization reads. Other roles read only
  // their own sources and permitted front-door data.
  return (
    <>
      {creatorSeat ? <StoredDataRefresh /> : <HomeDataRefresh />}
      {promoteRefused ? <StateBlock kind="attention" compact title="Promote to Work" body={promoteRefused} /> : null}
      {promoteView ? <PromotePanel view={promoteView} returnTo="/app" /> : null}
      {creatorSeat ? (
        <CreatorHome seat={creatorSeat} time={time} />
      ) : role === 'ADMIN' ? (
        <AdminHome session={session} principal={principal} readPersonal={readPersonal} groups={groups} />
      ) : (
        <ModuleHomeContent session={session} principal={principal} groups={groups} time={time} readPersonal={readPersonal} />
      )}
    </>
  );
}


// Module data and the independent, permission-filtered front door need not
// wait on each other. No additional personal read is introduced.
async function ModuleHomeContent({session, principal, groups, time, readPersonal}: {
  session: AuthSession;
  principal: { organizationId: string; userId: string };
  groups: readonly NavGroup[];
  time: ReturnType<typeof createTimeView>;
  readPersonal: () => Promise<import('./_home/admin-home').PersonalHomeReads & { queue: Awaited<ReturnType<typeof loadMyQueueForHome>>['rows'] }>;
}) {
  const [{ day, dayFailed, mail, mailFailed, needsYou, queue }, front] = await Promise.all([
    readPersonal(),
    loadFrontDoor({ session, principal, groups, time, executive: false }),
  ]);
  return <ModuleHome name={session.name} userId={session.userId} groups={groups} time={time} day={day} dayFailed={dayFailed} mail={mail} mailFailed={mailFailed} needsYou={needsYou} queue={queue} front={front} />;
}
