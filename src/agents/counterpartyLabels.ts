/**
 * What it is: replaces the name of who paid or received with a label: "Contato 1" (pt-BR) or "Contact 1" (en).
 * Why it exists: third-party names are personal data, so the model gets only the label. The same person keeps the
 *   same label within one agent run, so "Contato 1" still points at one person in the answer (decision 137).
 * The mapping lives in memory for one run; nothing is stored or sent. The screens still show the real names.
 * Used by: tools.ts (balance summary) and statementTools.ts (statement chat).
 */
import { createI18n } from '../i18n/index.ts';
import type { Locale } from '../i18n/locales.ts';

/** Turns a name into its label; no name stays null. */
export type CounterpartyLabeler = (name: string | null) => string | null;

/** Creates the labeler of ONE agent run: each new name gets the next number, a repeated name gets its old number. */
export function createCounterpartyLabeler(locale: Locale): CounterpartyLabeler {
  const prefix = createI18n(locale).t.labels.counterpartyLabel;
  const numbers = new Map<string, number>();
  return (name) => {
    if (!name) return null;
    let number = numbers.get(name);
    if (number === undefined) {
      number = numbers.size + 1;
      numbers.set(name, number);
    }
    return `${prefix} ${number}`;
  };
}
