// The published web handler has exhibited a hard timeout near 30 seconds.
// Budget the model call from the beginning of the sweep, leaving a margin for
// the governed ledger settlement, cache persistence, and response serialization.
export const TREND_SWEEP_BUDGET_MS = 23_000;
export function trendSweepSignal(caller: AbortSignal, budgetMs = TREND_SWEEP_BUDGET_MS): AbortSignal {
  return AbortSignal.any([caller, AbortSignal.timeout(budgetMs)]);
}
