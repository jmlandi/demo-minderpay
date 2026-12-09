/**
 * What it is: "does this resource belong to the signed-in account?" check for the screens.
 * Why it exists: on the screens the user can only touch their own account. If the id belongs to another account,
 *   we respond 404 (as if it didn't exist), without revealing that the resource exists.
 * Used by: web controllers that receive ids in the URL (charges, cards, receipt).
 */
import { NotFoundError } from '../../domain/errors.ts';

/** Throws NotFoundError if the resource doesn't belong to the session's account. */
export function ensureOwnedBy(sessionAccountId: string, resourceAccountId: string, resource: string, id: string): void {
  if (sessionAccountId !== resourceAccountId) throw new NotFoundError(resource, id);
}
