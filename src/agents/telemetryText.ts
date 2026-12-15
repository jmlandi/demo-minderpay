/**
 * What it is: takes counterparty names and free-text descriptions out of the text that goes to agent telemetry.
 * Why it exists: they are other people's data. A name becomes the label the model already uses ("Contato 1"); a
 *   description is dropped. Only the telemetry copy changes: the screen and the stored messages keep the real text.
 *   It finds whole names and descriptions from the account's history, ignoring case and accents; the words of a name
 *   may be spaced or marked up in any way. A part of a name (a first name alone) or a name that is not in the history
 *   is not found.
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
/** What may stand between two words of a name: spaces, line breaks, tabs and markdown marks. */
const NAME_GAP = '[\\s*_~`]+';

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
  const finds = findsFor(texts, label);
  const pattern = patternFor(finds);

  const text = (input: string): string => {
    if (!pattern) return input;
    const original = input.normalize('NFC');
    let result = '';
    let end = 0;
    for (const match of fold(original).matchAll(pattern)) {
      // One group for each find: the group that matched says which one it was.
      const found = finds[match.slice(1).findIndex((group) => group !== undefined)];
      result += original.slice(end, match.index) + (found?.replace() ?? DROPPED);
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

/** One thing to find in folded text, and what to write instead. */
interface Find {
  source: string;
  length: number;
  replace(): string;
}

/** Longest first, so a name inside a description goes with it. On a tie the name wins, because names come first. */
function findsFor({ names, descriptions }: PersonalTexts, label: CounterpartyLabeler): Find[] {
  const finds: Find[] = [];
  for (const name of names) {
    const words = fold(name.normalize('NFC')).split(new RegExp(NAME_GAP)).filter(Boolean);
    if (words.length === 0) continue;
    // The label is asked for only when the name shows up, so numbers follow the order of appearance.
    const replace = () => label(name) ?? DROPPED;
    finds.push({ source: words.map(escapeRegex).join(NAME_GAP), length: words.join(' ').length, replace });
  }
  for (const description of descriptions) {
    const key = fold(description.trim().normalize('NFC'));
    if (key.length >= MIN_DESCRIPTION_LENGTH) finds.push({ source: escapeRegex(key), length: key.length, replace: () => DROPPED });
  }
  return finds.sort((a, b) => b.length - a.length);
}

/** One pattern for all of them, in their order; null when there is nothing to find. */
function patternFor(finds: Find[]): RegExp | null {
  if (finds.length === 0) return null;
  const alternatives = finds.map((find) => `(${find.source})`);
  return new RegExp(`${NOT_INSIDE_BEFORE}(?:${alternatives.join('|')})${NOT_INSIDE_AFTER}`, 'gu');
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lower case without accents, one character for each character, so positions still match the original. */
function fold(text: string): string {
  let folded = '';
  for (let index = 0; index < text.length; index += 1) {
    folded += text.charAt(index).normalize('NFD').charAt(0).toLowerCase().charAt(0);
  }
  return folded;
}
