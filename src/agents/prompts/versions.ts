/**
 * What it is: the version of each agent prompt in this folder.
 * Why it exists: Agent Analytics compares answers by version, so a prompt change shows up as a new one.
 * Used by: AmplitudeAgentTelemetry.ts.
 */

/** Version of statement-chat.md. Bump when the prompt changes. */
export const STATEMENT_CHAT_PROMPT_VERSION = 'statement-chat@1';

/** Version of balance-summary.md. Bump when the prompt changes. */
export const BALANCE_SUMMARY_PROMPT_VERSION = 'balance-summary@1';
