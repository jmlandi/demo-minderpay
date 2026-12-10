/**
 * What it is: a check for quotes written in Title Case, where every word starts with a capital letter.
 * Why it exists: about half of the DummyJSON quotes are written like that ("Don'T Find Fault, Find A Remedy."),
 *   which looks wrong on the welcome page. We drop such quotes instead of rewriting them, because changing the case
 *   could break names and acronyms.
 * Used by: quotes/DummyJsonQuoteSource.ts.
 */

/** Fewer words than this is too short to judge: "Carpe Diem." is not a Title Case quote. */
const MIN_TITLE_WORDS = 3;

/** True when the text has at least 3 words with letters and every one of them starts with a capital letter. */
export function looksTitleCased(text: string): boolean {
  const initials = text
    .split(/\s+/)
    .filter((word) => /\p{L}/u.test(word))
    .map((word) => word.match(/\p{L}/u)?.[0] ?? '');
  return initials.length >= MIN_TITLE_WORDS && initials.every((letter) => /\p{Lu}/u.test(letter));
}
