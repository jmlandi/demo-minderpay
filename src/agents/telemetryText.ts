/**
 * What it is: takes counterparty names and free-text descriptions out of the text that goes to agent telemetry.
 * Why it exists: they are other people's data. A name becomes the label the model already uses ("Contato 1"); a
 *   description is dropped. Only the telemetry copy changes: the screen and the stored messages keep the real text.
 *   It finds whole names and descriptions from the account's history, ignoring case and accents. A part of a name
 *   (a first name alone) or a name that is not in the history is not found.
 * Used by: StatementChatAgent and BalanceSummaryAgent.
 */
import type { CounterpartyLabeler } from './counterpartyLabels.ts';

/** What stands where a description was. */
const DROPPED = '[…]';
/** Descriptions shorter than this identify nobody and would match everywhere. */
const MIN_DESCRIPTION_LENGTH = 3;
/** A match must not start or end inside a word or a number ("99" is not found in "R$ 99,00"). */
const NOT_INSIDE_BEFORE = String.raw`(?<![\p{L}\p{N}]|\p{N}[.,])`;
const NOT_INSIDE_AFTER = String.raw`(?![\p{L}\p{N}]|[.,]\p{N})`;

/** The names and descriptions to keep out. */
export interface PersonalTexts {
  names: string[];
  descriptions: string[];
}

export interface TelemetryScrubber {
  /** Cleans one text. */
  text(text: string): string;
  /** Cleans every string inside a value, such as a tool input or output. */
  value(value: unknown): unknown;
}

/** Creates the scrubber of ONE agent run. Pass the run's labeler, so a name keeps the number the model saw. */
export function createTelemetryScrubber(texts: PersonalTexts, label: CounterpartyLabeler): TelemetryScrubber {
  const replacements = replacementsFor(texts, label);
  const pattern = patternFor([...replacements.keys()]);

  const text = (input: string): string => {
    if (!pattern) return input;
    const original = input.normalize('NFC');
    let result = '';
    let end = 0;
    for (const match of fold(original).matchAll(pattern)) {
      result += original.slice(end, match.index) + (replacements.get(match[0])?.() ?? DROPPED);
      end = match.index + match[0].length;
    }
    return result + original.slice(end);
  };
  const value = (input: unknown): unknown => {
    if (typeof input === 'string') return text(input);
    if (Array.isArray(input)) return input.map(value);
    if (input === null || typeof input !== 'object') return input;
    return Object.fromEntries(Object.entries(input).map(([key, item]) => [key, value(item)]));
  };
  return { text, value };
}

/** Folded text to find → what to write instead. A text that is both a name and a description counts as a name. */
function replacementsFor({ names, descriptions }: PersonalTexts, label: CounterpartyLabeler): Map<string, () => string> {
  const replacements = new Map<string, () => string>();
  for (const description of descriptions) {
    const key = fold(description.trim().normalize('NFC'));
    if (key.length >= MIN_DESCRIPTION_LENGTH) replacements.set(key, () => DROPPED);
  }
  for (const name of names) {
    const key = fold(name.trim().normalize('NFC'));
    // The label is asked for only when the name shows up, so numbers follow the order of appearance.
    if (key) replacements.set(key, () => label(name) ?? DROPPED);
  }
  return replacements;
}

/** One pattern for all of them, longest first; null when there is nothing to find. */
function patternFor(keys: string[]): RegExp | null {
  if (keys.length === 0) return null;
  const alternatives = keys
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`${NOT_INSIDE_BEFORE}(?:${alternatives.join('|')})${NOT_INSIDE_AFTER}`, 'gu');
}

/** Lower case without accents, one character for each character, so positions still match the original. */
function fold(text: string): string {
  let folded = '';
  for (let index = 0; index < text.length; index += 1) {
    folded += text.charAt(index).normalize('NFD').charAt(0).toLowerCase().charAt(0);
  }
  return folded;
}
