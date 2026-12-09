/**
 * What it is: content card (block with an 18px radius).
 * Why it exists: groups related information. Variants:
 *   - light: light background with a subtle border (default);
 *   - dark: black background (balance, highlights) — where pastel tones may appear;
 *   - narrative: black with a colored stroke on the left (Minders "narrative" pattern, used for the agent).
 * Used by: almost every page.
 */
import type { Child } from 'hono/jsx';

export interface CardProps {
  children?: Child;
  variant?: 'light' | 'dark' | 'narrative';
  /** Small mono text above the content (e.g., "Available balance"). */
  eyebrow?: string;
  /** Optional card title. */
  title?: string;
}

/** Default card. */
export function Card({ children, variant = 'light', eyebrow, title }: CardProps) {
  return (
    <section class={`m-card m-card--${variant}`}>
      {eyebrow ? <p class="m-card__eyebrow">{eyebrow}</p> : null}
      {title ? <h2 class="m-card__title">{title}</h2> : null}
      {children}
    </section>
  );
}
