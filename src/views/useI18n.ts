/**
 * What it is: "hook" for JSX components to get the request language's texts and formatters.
 * Why it exists: avoids passing `t` from page to page via props. Uses Hono's `useRequestContext`
 *   (docs: https://hono.dev/docs/middleware/builtin/jsx-renderer#userequestcontext).
 *   Outside a request (e.g., a component rendered in a test), it falls back to Portuguese.
 * Used by: layout, components and pages.
 */
import { useRequestContext } from 'hono/jsx-renderer';
import { createI18n, type I18n } from '../i18n/index.ts';

/** Translation kit of the current request. */
export function useI18n(): I18n {
  try {
    return useRequestContext().get('i18n') ?? createI18n();
  } catch {
    return createI18n();
  }
}
