/**
 * What it is: the welcome screen shown for 2 seconds after "Sign in as…", with one quote and its author.
 * Why it exists: a short, calm moment between sign-in and home. The quote fades in, the author follows, and
 *   the meta refresh (see the controller) moves on to home. Behind it, Minders brand shapes drift through a
 *   frosted-glass layer. The scene and the glass are siblings of the quote, never its parents, so backdrop-filter
 *   still sees the shapes. CSS only: no client JavaScript.
 * Used by: controllers/web/WelcomeWebController.tsx.
 */
import type { Quote } from '../../quotes/Quote.ts';

export interface WelcomePageProps {
  quote: Quote;
}

/** Full-screen dark page: the brand shapes, the frosted glass over them, and the quote with its author. */
export function WelcomePage({ quote }: WelcomePageProps) {
  return (
    <section class="m-welcome">
      <div class="m-welcome__scene" aria-hidden="true">
        <img src="/static/brand/shapes/starburst-indigo.svg" alt="" class="m-welcome__shape m-welcome__shape--1" decoding="async" />
        <img src="/static/brand/shapes/sun-yellow.svg" alt="" class="m-welcome__shape m-welcome__shape--2" decoding="async" />
        <img src="/static/brand/shapes/flower-red.svg" alt="" class="m-welcome__shape m-welcome__shape--3" decoding="async" />
        <img src="/static/brand/shapes/sun-indigo-large.svg" alt="" class="m-welcome__shape m-welcome__shape--4" decoding="async" />
        <img src="/static/brand/shapes/badge-green.svg" alt="" class="m-welcome__shape m-welcome__shape--5" decoding="async" />
        <img src="/static/brand/shapes/badge-pink.svg" alt="" class="m-welcome__shape m-welcome__shape--6" decoding="async" />
      </div>
      <div class="m-welcome__glass" aria-hidden="true">
        <span class="m-welcome__blur m-welcome__blur--heavy"></span>
        <span class="m-welcome__blur m-welcome__blur--soft"></span>
        <span class="m-welcome__blur m-welcome__tint"></span>
      </div>
      <figure class="m-welcome__quote">
        <blockquote>
          <p>{quote.text}</p>
        </blockquote>
        <figcaption>{quote.author}</figcaption>
      </figure>
    </section>
  );
}
