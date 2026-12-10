/**
 * What it is: size limits shared by the validators and the screens.
 * Why it exists: the question limit must match in the API, the web form and the decision log (decision 47: 280).
 * Used by: agent.validators.ts, web.validators.ts and StatementChatPage.tsx.
 */

/** Largest free-form question to the agent, in characters. */
export const MAX_QUESTION_LENGTH = 280;
