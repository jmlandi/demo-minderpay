/**
 * What it is: web controller of the welcome page (GET /boas-vindas).
 * Why it exists: picks a quote and renders the welcome screen, which then sends the browser home after 2 seconds.
 *   The page is never cached, so each sign-in gets a fresh quote. The brand shapes and the glass are CSS only
 *   (see views/pages/WelcomePage.tsx), so this controller does not change for them.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { WebEnv } from '../../middlewares/session.ts';
import type { QuoteService } from '../../services/QuoteService.ts';
import { WelcomePage } from '../../views/pages/WelcomePage.tsx';

/** Total time on the welcome page: the quote and author fade in, then the meta refresh goes home. */
const WELCOME_SECONDS = 2;

export class WelcomeWebController {
  constructor(private readonly quotes: QuoteService) {}

  /** GET /boas-vindas — shows one quote and its author, then the meta refresh sends the browser to home. */
  async show(c: Context<WebEnv>) {
    const quote = await this.quotes.pick();
    c.header('Cache-Control', 'no-store');
    return c.render(<WelcomePage quote={quote} />, {
      immersive: true,
      refreshTo: { seconds: WELCOME_SECONDS, path: '/' },
    });
  }
}
