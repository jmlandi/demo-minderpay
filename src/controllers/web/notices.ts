/**
 * What it is: picks the success notice ("Charge created.") from the redirect's `?ok=`.
 * Why it exists: `ok` comes from the URL — any value. We only show notices that exist in the dictionary;
 *   unknown values are ignored.
 * Used by: web controllers for charges, cards and Pix keys.
 */

/** Dictionary notice for the `ok` key, or nothing. */
export function noticeFor<Notices extends Record<string, string>>(notices: Notices, ok?: string): string | undefined {
  if (!ok || !Object.hasOwn(notices, ok)) return undefined;
  return notices[ok];
}
