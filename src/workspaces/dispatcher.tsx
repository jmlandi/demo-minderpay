/**
 * What it is: a Hono handler that sends each request to the workspace of the signed-in user.
 * Why it exists: one server, many users: the email decides which database answers.
 *   Without a signed-in user, a browser page goes to the sign-in screen and an API call gets a JSON 401.
 *   A new user past the cap (MAX_WORKSPACES) gets the "full" page (503).
 * Used by: auth/gatedApp.ts (mounted for every route the sign-in routes do not take).
 */
import type { Context, Handler } from 'hono';
import { FullPage } from '../auth/AuthPage.tsx';
import { WorkspaceLimitError, type WorkspaceRegistry } from './WorkspaceRegistry.ts';

/** Finds the signed-in user's email for a request, or null when nobody is signed in. */
export type EmailResolver = (c: Context) => string | null;

/** Routes the request to the user's workspace app. Without an email it touches no database. */
export function createWorkspaceDispatcher(
  registry: Pick<WorkspaceRegistry, 'open'>,
  resolveEmail: EmailResolver,
): Handler {
  return (c) => {
    const email = resolveEmail(c);
    if (!email?.trim()) {
      // A browser asking for a page goes to the sign-in screen; anything else gets a plain JSON 401.
      if (c.req.method === 'GET' && (c.req.header('accept') ?? '').includes('text/html')) {
        return c.redirect('/auth/login');
      }
      return c.json({ error: 'Unauthorized' }, 401);
    }
    try {
      return registry.open(email).app.fetch(c.req.raw);
    } catch (error) {
      if (error instanceof WorkspaceLimitError) {
        return c.html(<FullPage />, 503);
      }
      throw error;
    }
  };
}
