/**
 * What it is: contract for recording product events (analytics).
 * Why it exists: services fire events without knowing where they go. Today they go to the console;
 *   tomorrow, to Amplitude or Braze — only swapping the implementation in container.ts.
 * Used by: services; implemented by ConsoleTracker (and by the test fake).
 *
 * Conventions: event name in snake_case in the `object_action` format (e.g., `pix_sent`).
 * Properties NEVER carry personal data (CPF, email, name, phone) — only ids, amounts and types.
 */

/** Events known by the app (a closed list avoids misspelled names). */
export type AnalyticsEvent =
  | 'account_created'
  | 'pix_sent'
  | 'pix_received'
  | 'pix_key_created'
  | 'pix_key_deleted'
  | 'card_purchase_made'
  | 'charge_created'
  | 'charge_paid'
  | 'agent_summary_requested'
  | 'statement_agent_question_asked';

/** Simple values, easy to send to any analytics tool. */
export type AnalyticsProperties = Record<string, string | number | boolean | null>;

export interface IAnalyticsTracker {
  track(event: AnalyticsEvent, properties: AnalyticsProperties): void;
}
