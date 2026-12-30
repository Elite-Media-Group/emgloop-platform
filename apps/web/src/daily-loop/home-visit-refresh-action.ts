'use server';

import { getSession } from '../auth/auth';
import { creatorSeatOf } from '../creator/creator-runtime';
import { refreshCalendarOnVisit } from './your-day';
import { refreshMailOnVisit } from './mail';
import { refreshHomeSources } from '../time/home-refresh';

/** Same visit refreshes as before, now requested only after Home is usable. */
export async function refreshHomeOnVisit(): Promise<boolean> {
  const session = await getSession();
  if (!session || await creatorSeatOf(session)) return false;
  const principal = { organizationId: session.organizationId, userId: session.userId };
  const timed = async (route: string, refresh: () => Promise<boolean>) => {
    const started = performance.now();
    try {
      return await refresh();
    } catch (error) {
      console.warn('loop-performance', { route, outcome: 'failed' });
      throw error;
    } finally {
      console.info('loop-performance', { route, elapsedMs: Math.round(performance.now() - started) });
    }
  };
  return refreshHomeSources(
    () => timed('home-calendar-refresh', () => refreshCalendarOnVisit(principal)),
    () => timed('home-mail-refresh', () => refreshMailOnVisit(principal)),
  );
}
