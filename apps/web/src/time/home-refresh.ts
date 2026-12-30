/** Independent source refreshes must never block or suppress each other. No user data is returned. */
export async function refreshHomeSources(calendar: () => Promise<boolean>, mail: () => Promise<boolean>): Promise<boolean> {
  const results = await Promise.allSettled([
    Promise.resolve().then(calendar),
    Promise.resolve().then(mail),
  ]);
  // A rejected attempt may have recorded a failed run, which the stored view should reflect.
  return results.some((result) => result.status === 'rejected' || result.value);
}
