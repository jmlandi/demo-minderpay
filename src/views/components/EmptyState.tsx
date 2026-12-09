/**
 * What it is: message for empty lists ("No transactions here").
 * Why it exists: an empty screen with no explanation looks like an error; here we say what to do next.
 * Used by: statement, charges, cards.
 */
import type { Child } from 'hono/jsx';

export interface EmptyStateProps {
  title: string;
  description?: string;
  /** Optional action (e.g., a Button). */
  children?: Child;
}

/** Empty state block. */
export function EmptyState({ title, description, children }: EmptyStateProps) {
  return (
    <div class="m-empty">
      <p class="m-empty__title">{title}</p>
      {description ? <p class="m-empty__description">{description}</p> : null}
      {children}
    </div>
  );
}
