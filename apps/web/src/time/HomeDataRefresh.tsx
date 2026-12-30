'use client';

import { useEffect, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { refreshHomeOnVisit } from '../daily-loop/home-visit-refresh-action';
import { STORED_REFRESH_INTERVAL_MS, shouldRefreshStoredView } from './stored-refresh-policy';

const INITIAL_DELAY_MS = 1_500;

function viewIsIdle() {
  const focused = document.activeElement;
  const editing = focused instanceof HTMLElement && (focused.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(focused.tagName));
  return { visible: document.visibilityState === 'visible', editing, assistantOpen: !!document.querySelector('#loop-assistant-panel') };
}

/** Home hydrates from stored data first; only an idle, visible view asks for provider freshness. */
export function HomeDataRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const lastRefresh = useRef(Date.now() - STORED_REFRESH_INTERVAL_MS + INITIAL_DELAY_MS);
  const first = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const now = Date.now();
      if (!shouldRefreshStoredView({ now, lastRefresh: lastRefresh.current, pending: pending || inFlight.current, ...viewIsIdle() })) return;
      const initial = first.current;
      first.current = false;
      lastRefresh.current = now;
      inFlight.current = true;
      let changed = false;
      try {
        changed = await refreshHomeOnVisit();
      } catch {
        // The next stored read still works even when the action could not complete.
      } finally {
        inFlight.current = false;
      }
      if (!active || (initial && !changed)) return;
      const { visible, editing, assistantOpen } = viewIsIdle();
      if (visible && !editing && !assistantOpen) startTransition(() => router.refresh());
    };
    const initialTimer = setTimeout(refresh, INITIAL_DELAY_MS);
    const timer = setInterval(refresh, STORED_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearTimeout(initialTimer);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [pending, router]);
  return null;
}
