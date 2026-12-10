/**
 * What it is: a Hono handler that sends each request to the workspace of the signed-in user.
 * Why it exists: one server, many users: the email decides which database answers.
 * Used by: nothing yet. It is built and tested now; mounting it comes with the sign-in PR.
 */
import type { Context, Handler } from 'hono';
import type { WorkspaceRegistry } from './WorkspaceRegistry.ts';

/** Finds the signed-in user's email for a request, or null when nobody is signed in. */
export type EmailResolver = (c: Context) => string | null;

/** Routes the request to the user's workspace app. Without an email it answers 401 and touches no database. */
export function createWorkspaceDispatcher(
  registry: Pick<WorkspaceRegistry, 'open'>,
  resolveEmail: EmailResolver,
): Handler {
  return (c) => {
    const email = resolveEmail(c);
    if (!email?.trim()) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    return registry.open(email).app.fetch(c.req.raw);
  };
}
