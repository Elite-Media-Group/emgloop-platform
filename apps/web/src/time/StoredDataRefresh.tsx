'use client';

import { useEffect, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';

import { STORED_REFRESH_INTERVAL_MS, shouldRefreshStoredView } from './stored-refresh-policy';

/** Re-read the server's stored view; no provider fetch or model invocation here. */
export function StoredDataRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const lastRefresh = useRef(Date.now());
  useEffect(() => {
    const refresh = () => {
      const now = Date.now();
      const focused = document.activeElement;
      const editing = focused instanceof HTMLElement && (focused.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(focused.tagName));
      if (!shouldRefreshStoredView({ now, lastRefresh: lastRefresh.current, pending, visible: document.visibilityState === 'visible', editing, assistantOpen: !!document.querySelector('#loop-assistant-panel') })) return;
      lastRefresh.current = now;
      startTransition(() => router.refresh());
    };
    const timer = setInterval(refresh, STORED_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [pending, router]);
  return null;
}
