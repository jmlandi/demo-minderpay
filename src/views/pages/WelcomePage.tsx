/**
 * What it is: the welcome screen shown for about 3 seconds after "Sign in as…", with one quote.
 * Why it exists: a short, calm moment between sign-in and home. Everything eases in and out, and the page
 *   moves on by itself (see the meta refresh in AppLayout). CSS only: the page has no client JavaScript.
 * Used by: controllers/web/WelcomeWebController.tsx.
 */
import type { Quote } from '../../quotes/Quote.ts';
import { useI18n } from '../useI18n.ts';

export interface WelcomePageProps {
  firstName: string;
  quote: Quote;
}

/** Full-screen dark page: prompt line, greeting, quote, decorative orb and progress bar, and a skip link. */
export function WelcomePage({ firstName, quote }: WelcomePageProps) {
  const { t } = useI18n();
  return (
    <section class="m-welcome">
      <p class="m-welcome__prompt">
        {t.welcome.prompt}
        <span class="m-welcome__cursor">_</span>
      </p>
      <p class="m-welcome__hello">{t.welcome.hello(firstName)}</p>
      <figure class="m-welcome__quote">
        <blockquote>
          <p>{quote.text}</p>
        </blockquote>
        <figcaption>— {quote.author}</figcaption>
      </figure>
      <div class="m-welcome__orb" aria-hidden="true"></div>
      <div class="m-welcome__progress" aria-hidden="true"></div>
      <a class="m-welcome__skip" href="/">
        {t.welcome.skip}
      </a>
    </section>
  );
}
