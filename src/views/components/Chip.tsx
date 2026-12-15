/**
 * What it is: "chip" — short pill label (status, filter, category).
 * Why it exists: it's one of the few places where the brand's pastel colors show up (≤5% of the screen).
 *   Semantics: mint = money in/ok, coral = money out/alert, lavender = agent/highlight, cyan = information.
 *   On a light background the CSS uses the dark variants (-dark) of the same color, for contrast.
 * Used by: statement, charges, cards, agent and login pages.
 */
import type { Child } from 'hono/jsx';
import type { ClickId } from '../../analytics/trackingPlan.ts';

export type ChipTone = 'neutral' | 'mint' | 'coral' | 'lavender' | 'cyan';

export interface ChipProps {
  children?: Child;
  tone?: ChipTone;
  /** With `href`, the chip becomes a link (used as a filter). */
  href?: string;
  /** Marks the selected filter (filled). */
  active?: boolean;
  /** Click id from the tracking plan (links only). */
  track?: ClickId;
  /** Marks the link as one that public/js/agent.js locks while an agent run is on (data-agent-lock). */
  agentLock?: boolean;
}

/** Status or filter chip. */
export function Chip({ children, tone = 'neutral', href, active, track, agentLock }: ChipProps) {
  const className = ['m-chip', `m-chip--${tone}`, active ? 'm-chip--active' : ''].filter(Boolean).join(' ');
  if (href) {
    return (
      <a
        class={className}
        href={href}
        aria-current={active ? 'page' : undefined}
        data-track={track}
        data-agent-lock={agentLock ? '' : undefined}
      >
        {children}
      </a>
    );
  }
  return <span class={className}>{children}</span>;
}
