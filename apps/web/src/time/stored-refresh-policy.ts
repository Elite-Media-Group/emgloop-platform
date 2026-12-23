/** Lower-frequency stored-view fallback; do not refresh when a view is hidden or being edited. */
export const STORED_REFRESH_INTERVAL_MS = 60_000;
export function shouldRefreshStoredView(input: { now: number; lastRefresh: number; pending: boolean; visible: boolean; editing: boolean; assistantOpen: boolean }) {
  return !input.pending && input.visible && !input.editing && !input.assistantOpen
    && input.now - input.lastRefresh >= STORED_REFRESH_INTERVAL_MS;
}
