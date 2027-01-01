/**
 * Cheap, best-effort coalescing for the signed worker route on warm web instances.
 * Never caches evidence, user permissions, successful work or failures. A cold instance
 * simply checks again; durable database leases still own all work and retry decisions.
 */
export function createCreatorMailSchedule(now = () => Date.now(), quietMs = 60_000) {
  let maintenanceUntil = 0, emptySynthesisUntil = 0;
  return {
    async maintenance(check: () => Promise<boolean>): Promise<boolean> {
      if (now() < maintenanceUntil) return true;
      const ready = await check();
      if (ready) maintenanceUntil = now() + quietMs;
      return ready;
    },
    async synthesis(pass: () => Promise<Record<string, number>>): Promise<Record<string, number>> {
      if (now() < emptySynthesisUntil) return {};
      const outcomes = await pass();
      if (Object.keys(outcomes).length === 0) emptySynthesisUntil = now() + quietMs;
      return outcomes;
    },
  };
}
