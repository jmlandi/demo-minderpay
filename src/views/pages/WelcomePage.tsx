/**
 * What it is: the welcome screen shown for 5 seconds after "Sign in as…", with one quote and its author.
 * Why it exists: a short, calm moment between sign-in and home. The quote fades in, the author follows, and
 *   the page fades out before the meta refresh (see the controller) moves on to home. CSS only: no client JavaScript.
 * Used by: controllers/web/WelcomeWebController.tsx.
 */
import type { Quote } from '../../quotes/Quote.ts';

export interface WelcomePageProps {
  quote: Quote;
}

/** Full-screen dark page with the quote and its author, and nothing else. */
export function WelcomePage({ quote }: WelcomePageProps) {
  return (
    <section class="m-welcome">
      <figure class="m-welcome__quote">
        <blockquote>
          <p>{quote.text}</p>
        </blockquote>
        <figcaption>— {quote.author}</figcaption>
      </figure>
    </section>
  );
}
