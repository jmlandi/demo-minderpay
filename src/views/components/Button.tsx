/**
 * What it is: button (or link that looks like a button) in Minders style: outlined pill.
 * Why it exists: a single look for actions. `primary` = the screen's main action (filled).
 * Used by: pages and forms.
 */
import type { Child } from 'hono/jsx';
import type { ClickId } from '../../analytics/trackingPlan.ts';

export interface ButtonProps {
  children?: Child;
  /** primary = filled (1 per screen); secondary = outline; ghost = text only. */
  variant?: 'primary' | 'secondary' | 'ghost';
  /** With `href`, it becomes an <a> link; without it, a <button>. */
  href?: string;
  type?: 'submit' | 'button';
  /** Takes the full width (good for the main action on mobile). */
  block?: boolean;
  name?: string;
  value?: string;
  /** Click id from the tracking plan; without it, the click is not recorded. */
  track?: ClickId;
  /** Text public/js/agent.js puts on the button while its form is being answered (data-busy-label). */
  busyLabel?: string;
  /** Marks the button as one that public/js/agent.js locks while an agent run is on (data-agent-lock). */
  agentLock?: boolean;
}

/** Default button/link. */
export function Button({ children, variant = 'secondary', href, type = 'submit', block, name, value, track, busyLabel, agentLock }: ButtonProps) {
  const className = ['m-button', `m-button--${variant}`, block ? 'm-button--block' : ''].filter(Boolean).join(' ');
  if (href) {
    return (
      <a class={className} href={href} data-track={track} data-busy-label={busyLabel} data-agent-lock={agentLock ? '' : undefined}>
        {children}
      </a>
    );
  }
  return (
    <button
      class={className}
      type={type}
      name={name}
      value={value}
      data-track={track}
      data-busy-label={busyLabel}
      data-agent-lock={agentLock ? '' : undefined}
    >
      {children}
    </button>
  );
}
