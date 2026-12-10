/**
 * What it is: safety test of the brand SVGs under public/brand/.
 * Why it exists: the SVGs are served from this app and shown on the welcome page. They must stay plain shapes:
 *   no script, no event attribute, no link and no foreignObject (which can hold HTML).
 * Used by: `npm test`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const BRAND_DIR = fileURLToPath(new URL('../../../public/brand', import.meta.url));
const svgFiles = readdirSync(BRAND_DIR, { recursive: true })
  .map(String)
  .filter((name) => name.endsWith('.svg'))
  .map((name) => join(BRAND_DIR, name));

describe('brand SVGs', () => {
  it('has the four shapes the welcome page uses, by name', () => {
    for (const name of ['starburst-indigo.svg', 'sun-yellow.svg', 'flower-red.svg', 'sun-indigo-large.svg']) {
      expect(svgFiles.some((file) => file.endsWith(`/${name}`))).toBe(true);
    }
  });

  it('has no badge shapes (they were removed from the welcome page)', () => {
    expect(svgFiles.some((file) => /badge-/.test(file))).toBe(false);
  });

  for (const file of svgFiles) {
    it(`${file.slice(BRAND_DIR.length + 1)} is a plain shape: no script, event attribute, link or foreignObject`, () => {
      const svg = readFileSync(file, 'utf8');
      expect(svg).not.toMatch(/<script/i);
      expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg).not.toMatch(/href/i);
      expect(svg).not.toMatch(/foreignObject/i);
      expect(svg).not.toMatch(/<!ENTITY/i);
    });
  }
});
