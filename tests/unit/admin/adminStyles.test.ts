/**
 * What it is: checks on the stylesheets of the admin panel and the sign-in page.
 * Why it exists: every colour must come from tokens.css, and the admin buttons share one padding. A hex value typed
 *   into a stylesheet, or a code tag left light on light, is easy to miss in review.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** A stylesheet without its comments, so a "#28" in a comment is not read as a colour. */
function css(name: string): string {
  return readFileSync(join(process.cwd(), 'public', 'styles', name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(sheet: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(sheet)?.[1] ?? '';
}

const NAMED_COLOURS = /:[^;{}]*(?<![-\w])(white|black|red|green|blue|gray|grey|yellow|orange|purple)(?![-\w])/i;

describe('admin and sign-in stylesheets: colours come from the tokens', () => {
  it.each(['admin.css', 'auth.css'])('%s has no hex colour, no rgb() or hsl(), and no named colour', (name) => {
    const sheet = css(name);
    expect(sheet).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(sheet).not.toMatch(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i);
    expect(sheet).not.toMatch(NAMED_COLOURS);
  });
});

describe('status styles', () => {
  it.each([
    '.m-admin__pill--active',
    '.m-admin__pill--dry_run',
    '.m-admin__hero .m-admin__pill--active',
    '.m-admin__hero .m-admin__pill--dry_run',
    '.m-admin__live-mode--sent',
  ])('%s has a rule', (selector) => {
    expect(rule(css('admin.css'), selector)).not.toBe('');
  });
});

describe('admin buttons', () => {
  it('the padding is one token, used by the admin buttons and the sign-in button', () => {
    expect(css('tokens.css')).toContain('--m-admin-btn-padding: 12px 20px;');
    expect(rule(css('admin.css'), '.m-admin-btn')).toContain('padding: var(--m-admin-btn-padding);');
    expect(rule(css('auth.css'), '.m-auth__button')).toContain('padding: var(--m-admin-btn-padding);');
  });

  it('the base button is a 44px pill with weight 600', () => {
    const base = rule(css('admin.css'), '.m-admin-btn');
    expect(base).toContain('min-height: 44px;');
    expect(base).toContain('border-radius: var(--m-radius-pill);');
    expect(base).toContain('font-weight: 600;');
  });

  it.each(['primary', 'secondary', 'danger', 'demo', 'signout'])('has the %s variant with a hover', (variant) => {
    const sheet = css('admin.css');
    expect(sheet).toContain(`.m-admin-btn--${variant}`);
    expect(sheet).toMatch(new RegExp(`\\.m-admin-btn--${variant}:hover`));
  });

  it('has the focus, press, disabled and busy states', () => {
    const sheet = css('admin.css');
    expect(sheet).toContain(':focus-visible');
    expect(sheet).toContain('.m-admin-btn:active');
    expect(sheet).toContain(".m-admin-btn[aria-disabled='true']");
    expect(sheet).toContain(".m-admin-btn[aria-busy='true']");
  });
});

describe('admin layout', () => {
  it('code is dark text on a light pill, so event names can be read', () => {
    const code = rule(css('admin.css'), '.m-admin code');
    expect(code).toContain('color: var(--m-black);');
    expect(code).toContain('background: var(--m-surface);');
    expect(code).toContain('border: 1px solid var(--m-line);');
  });

  it('the main area has no maximum width, and motion can be turned off', () => {
    const sheet = css('admin.css');
    expect(sheet).not.toContain('1040px');
    expect(sheet).toContain('prefers-reduced-motion: reduce');
  });
});
