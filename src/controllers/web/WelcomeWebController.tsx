/**
 * What it is: web controller of the welcome page (GET /boas-vindas).
 * Why it exists: picks a quote and renders the welcome screen with the customer's first name.
 *   The page is never cached, so each sign-in gets a fresh quote.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import type { WebEnv } from '../../middlewares/session.ts';
import type { QuoteService } from '../../services/QuoteService.ts';
import { firstName } from '../../views/format.ts';
import { WelcomePage } from '../../views/pages/WelcomePage.tsx';

const WELCOME_SECONDS = 3;

export class WelcomeWebController {
  constructor(private readonly quotes: QuoteService) {}

  /** GET /boas-vindas — shows one quote, then the meta refresh sends the browser to home. */
  async show(c: Context<WebEnv>) {
    const { customer } = c.get('session');
    const quote = await this.quotes.pick();
    c.header('Cache-Control', 'no-store');
    return c.render(<WelcomePage firstName={firstName(customer.name)} quote={quote} />, {
      immersive: true,
      refreshTo: { seconds: WELCOME_SECONDS, path: '/' },
    });
  }
}
