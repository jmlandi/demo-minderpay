/**
 * What it is: the Minders anagram (the "m" with the dot) as inline SVG.
 * Why it exists: inline SVG inherits the text color (`fill: currentColor`), so the same logo
 *   works on light and dark backgrounds. We read the official file once, so the drawing isn't duplicated.
 * Used by: the Header component, the admin sidebar (admin/AdminPages.tsx) and the sign-in pages (auth/AuthPage.tsx).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LOGO_PATH = join(process.cwd(), 'public', 'brand', 'minders-anagrama.svg');

/** Extracts only what matters from the file: the viewBox and the paths (ignores metadata and styles). */
function loadLogoShape(): { viewBox: string; paths: string[] } {
  const svg = readFileSync(LOGO_PATH, 'utf8');
  const viewBox = /viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 100 100';
  const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((match) => match[1] ?? '');
  return { viewBox, paths };
}

const shape = loadLogoShape();

/** Minders logo. The color comes from the parent element's CSS (only --m-black or --m-white). */
export function Logo({ label = 'Minders' }: { label?: string }) {
  return (
    <svg class="m-logo" viewBox={shape.viewBox} role="img" aria-label={label} xmlns="http://www.w3.org/2000/svg">
      {shape.paths.map((d) => (
        <path d={d} />
      ))}
    </svg>
  );
}
