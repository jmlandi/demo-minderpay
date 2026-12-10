/**
 * What it is: a test of the welcome page shape paths in public/styles/welcome.css.
 * Why it exists: the brand shapes drift behind the quote. This reads the CSS numbers (default lanes for landscape,
 *   the portrait block for phones) and simulates each shape every 50 ms from 0 to 2 s, with the same timing as the
 *   browser (linear, alternate, negative delay). It checks that no shape box touches the quote text, that the three
 *   small shapes each cross the sharp window at some point, that at most 2 of the 4 shapes are inside it at any
 *   step, and that phones get lanes above and below the quote band. The simulation is an estimate: the browser
 *   check is in the PR.
 * Used by: `npm test`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CSS_FILE = fileURLToPath(new URL('../../../public/styles/welcome.css', import.meta.url));
const SHAPES_DIR = fileURLToPath(new URL('../../../public/brand/shapes/', import.meta.url));
const SHAPE_FILES = ['starburst-indigo', 'sun-yellow', 'flower-red', 'sun-indigo-large'];
// The three small shapes (indexes 0-2) must each cross the clear oval; the large one (index 3) may stay in the blur.
const SMALL_SHAPES = [0, 1, 2];
const SHAPE_COUNT = SHAPE_FILES.length;

// The quote box, as in the page: 11px text, at most 32 characters wide, 80px tall, centred; 24px side padding.
const QUOTE_MAX_W = 11 * 0.55 * 32; // 193.6 px
const QUOTE_HALF_H = 40;
const SIDE_PAD = 24;
// The clear window: the radial mask is 26% of the width and 20% of the height, clear up to 80% of its radius.
const CLEAR_RX = 0.26;
const CLEAR_RY = 0.2;
const CLEAR_EDGE = 0.8;

const SAMPLE_TIMES = Array.from({ length: 41 }, (_, step) => step * 0.05);
const LANDSCAPE_VIEWPORTS: Array<[number, number]> = [
  [1512, 866],
  [1280, 720],
  [1366, 768],
];
const PORTRAIT_VIEWPORTS: Array<[number, number]> = [
  [390, 844],
  [360, 740],
];

const css = readFileSync(CSS_FILE, 'utf8');
const mediaAt = css.indexOf('@media (orientation: portrait)');
if (mediaAt < 0) throw new Error('welcome.css has no @media (orientation: portrait) block');
const mediaOpen = css.indexOf('{', mediaAt);
let depth = 0;
let mediaClose = -1;
for (let i = mediaOpen; i < css.length && mediaClose < 0; i++) {
  if (css[i] === '{') depth++;
  if (css[i] === '}') {
    depth--;
    if (depth === 0) mediaClose = i;
  }
}
const portraitCss = css.slice(mediaOpen + 1, mediaClose);
const landscapeCss = css.slice(0, mediaAt) + css.slice(mediaClose + 1);

type VarMap = Map<string, string>;

/** Reads the custom properties of each .m-welcome__shape--N rule in a piece of CSS. */
function readShapeRules(source: string): Map<number, VarMap> {
  const rules = new Map<number, VarMap>();
  for (const match of source.matchAll(/\.m-welcome__shape--(\d)\s*\{([^}]*)\}/g)) {
    const n = Number(match[1]);
    const vars: VarMap = rules.get(n) ?? new Map<string, string>();
    for (const declaration of (match[2] ?? '').split(';')) {
      const decl = /^\s*--([a-z0-9]+)\s*:\s*(.+?)\s*$/.exec(declaration);
      if (decl) vars.set(decl[1] ?? '', decl[2] ?? '');
    }
    rules.set(n, vars);
  }
  return rules;
}

const defaultRules = readShapeRules(landscapeCss);
const portraitRules = readShapeRules(portraitCss);

function valueIn(raw: string, unit: string): number {
  const match = new RegExp(`^(-?\\d+(?:\\.\\d+)?)${unit}$`).exec(raw);
  if (!match) throw new Error(`expected a value in ${unit}, got "${raw}"`);
  return Number(match[1]);
}

interface Lane {
  size: { min: number; vmin: number; max: number };
  x0: number; // vw
  y0: number; // vh
  x2: number; // vw
  y2: number; // vh
  rx: number; // vw, rest point
  ry: number; // vh, rest point
  rot: number; // degrees at the end of the lane
  dur: number; // seconds
  delay: number; // seconds (negative)
}

function laneFrom(vars: VarMap | undefined, n: number): Lane {
  const get = (name: string): string => {
    const value = vars?.get(name);
    if (value === undefined) throw new Error(`shape ${n} has no --${name}`);
    return value;
  };
  const size = /^clamp\(\s*(\d+)px,\s*(\d+)vmin,\s*(\d+)px\s*\)$/.exec(get('size'));
  if (!size) throw new Error(`shape ${n} size must be clamp(Npx, Nvmin, Npx)`);
  return {
    size: { min: Number(size[1]), vmin: Number(size[2]), max: Number(size[3]) },
    x0: valueIn(get('x0'), 'vw'),
    y0: valueIn(get('y0'), 'vh'),
    x2: valueIn(get('x2'), 'vw'),
    y2: valueIn(get('y2'), 'vh'),
    rx: valueIn(get('rx'), 'vw'),
    ry: valueIn(get('ry'), 'vh'),
    rot: valueIn(get('rot'), 'deg'),
    dur: valueIn(get('dur'), 's'),
    delay: valueIn(get('delay'), 's'),
  };
}

const SHAPE_NUMBERS = Array.from({ length: SHAPE_COUNT }, (_, index) => index + 1);
const LANDSCAPE_LANES: Lane[] = SHAPE_NUMBERS.map((n) => laneFrom(defaultRules.get(n), n));
// The portrait block only overrides the positions; sizes, durations and delays come from the default rules.
const PORTRAIT_LANES: Lane[] = SHAPE_NUMBERS.map((n) => {
  const merged: VarMap = new Map([...(defaultRules.get(n) ?? []), ...(portraitRules.get(n) ?? [])]);
  return laneFrom(merged, n);
});

// Rotated bounding box: the element is a box of width S and height S x aspect, centred on the layout centre plus
// the margin offset (the CSS margin uses --size, not the height), then translated and rotated about its centre.
// The rotated half-extents are exact (what getBoundingClientRect reports), not a fixed fraction of the size.
interface Box {
  dx: number; // centre offset from the viewport centre, px
  dy: number;
  ex: number; // rotated bounding box half-width, px
  ey: number; // rotated bounding box half-height, px
  d: number; // normalised distance from the centre of the clear window (inside when below CLEAR_EDGE)
}

function aspectOf(index: number): number {
  const file = SHAPE_FILES[index];
  if (!file) throw new Error(`no shape file for index ${index}`);
  const svg = readFileSync(join(SHAPES_DIR, `${file}.svg`), 'utf8');
  const view = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!view) throw new Error(`${file}.svg has no viewBox`);
  return Number(view[2]) / Number(view[1]);
}
const ASPECT = SHAPE_FILES.map((_, index) => aspectOf(index));

function sizePx(lane: Lane, W: number, H: number): number {
  return Math.max(lane.size.min, Math.min((lane.size.vmin * Math.min(W, H)) / 100, lane.size.max));
}

function boxAt(index: number, lane: Lane, W: number, H: number, tx: number, ty: number, degrees: number): Box {
  const aspect = ASPECT[index] ?? 1;
  const size = sizePx(lane, W, H);
  const radians = (degrees * Math.PI) / 180;
  const hw = size / 2;
  const hh = (size * aspect) / 2;
  const ex = hw * Math.abs(Math.cos(radians)) + hh * Math.abs(Math.sin(radians));
  const ey = hw * Math.abs(Math.sin(radians)) + hh * Math.abs(Math.cos(radians));
  const dx = tx;
  const dy = ty + (size * (aspect - 1)) / 2;
  return { dx, dy, ex, ey, d: Math.hypot(dx / (CLEAR_RX * W), dy / (CLEAR_RY * H)) };
}

/** The shape at time t (seconds): linear, alternate, with its negative delay (elapsed = t - delay). */
function shapeAt(index: number, lane: Lane, W: number, H: number, t: number): Box {
  const elapsed = t - lane.delay;
  const iteration = Math.floor(elapsed / lane.dur);
  const fraction = (elapsed - iteration * lane.dur) / lane.dur;
  const p = iteration % 2 === 0 ? fraction : 1 - fraction;
  return boxAt(
    index,
    lane,
    W,
    H,
    ((lane.x0 + (lane.x2 - lane.x0) * p) * W) / 100,
    ((lane.y0 + (lane.y2 - lane.y0) * p) * H) / 100,
    lane.rot * p,
  );
}

/** A still point of a lane: the rest point (no rotation) or one end of the path. */
function pointBox(index: number, lane: Lane, W: number, H: number, x: number, y: number, degrees: number): Box {
  return boxAt(index, lane, W, H, (x * W) / 100, (y * H) / 100, degrees);
}

const overlapsQuote = (box: Box, W: number): boolean =>
  Math.abs(box.dx) < box.ex + Math.min(W - 2 * SIDE_PAD, QUOTE_MAX_W) / 2 && Math.abs(box.dy) < box.ey + QUOTE_HALF_H;

/** True when the box reaches into the horizontal band the quote text occupies (full width). */
const crossesBand = (box: Box): boolean => Math.abs(box.dy) - box.ey < QUOTE_HALF_H;
const inside = (box: Box): boolean => box.d < CLEAR_EDGE;

function lanesFor(W: number, H: number): Lane[] {
  return H > W ? PORTRAIT_LANES : LANDSCAPE_LANES;
}

/** Every shape's box at every sample time. */
function samples(W: number, H: number, lanes: Lane[]): Box[][] {
  return SAMPLE_TIMES.map((t) => lanes.map((lane, index) => shapeAt(index, lane, W, H, t)));
}

describe('welcome.css shape lanes: structure', () => {
  it('has four default lanes, each with a size, a path, a rest point and timing', () => {
    expect(LANDSCAPE_LANES).toHaveLength(4);
    for (const lane of LANDSCAPE_LANES) {
      expect(lane.size.vmin).toBeGreaterThan(0);
      expect(lane.size.max).toBeGreaterThanOrEqual(lane.size.min);
    }
  });

  it('has portrait overrides for all four shapes', () => {
    for (const n of SHAPE_NUMBERS) {
      expect(portraitRules.get(n)?.get('x0')).toBeDefined();
      expect(portraitRules.get(n)?.get('rot')).toBeDefined();
    }
  });

  it('keeps each duration between 2.5 and 3 s and each delay between 0 and -0.6 s', () => {
    for (const lane of [...LANDSCAPE_LANES, ...PORTRAIT_LANES]) {
      expect(lane.dur).toBeGreaterThanOrEqual(2.5);
      expect(lane.dur).toBeLessThanOrEqual(3);
      expect(lane.delay).toBeLessThanOrEqual(0);
      expect(lane.delay).toBeGreaterThanOrEqual(-0.6);
    }
  });

  it('moves each shape with one linear, alternating animation on transform only, with two keyframes', () => {
    const rule = /\.m-welcome__shape\s*\{([^}]*)\}/.exec(landscapeCss)?.[1] ?? '';
    expect(rule).toMatch(/animation:\s*m-welcome-drift\s+var\(--dur\)\s+linear\s+var\(--delay\)\s+infinite\s+alternate/);

    const keyframes = /@keyframes m-welcome-drift\s*\{([\s\S]*?)\n\}/.exec(landscapeCss)?.[1] ?? '';
    expect(keyframes.match(/\{/g)).toHaveLength(2);
    expect(keyframes).toMatch(/\bfrom\s*\{/);
    expect(keyframes).toMatch(/\bto\s*\{/);
    const properties = [...keyframes.matchAll(/([a-z-]+)\s*:/g)].map((match) => match[1]);
    expect(new Set(properties)).toEqual(new Set(['transform']));
  });
});

describe('welcome.css shape lanes: landscape (default lanes)', () => {
  it('has at least 2 lanes on the left half and 2 on the right (by path midpoint)', () => {
    const left = LANDSCAPE_LANES.filter((lane) => lane.x0 + lane.x2 < 0).length;
    expect(left).toBeGreaterThanOrEqual(2);
    expect(LANDSCAPE_LANES.length - left).toBeGreaterThanOrEqual(2);
  });

  for (const [W, H] of LANDSCAPE_VIEWPORTS) {
    describe(`${W}x${H}`, () => {
      const lanes = lanesFor(W, H);
      const boxes = samples(W, H, lanes);

      it('no shape box touches the quote text at rest or at any time from 0 to 2 s', () => {
        for (const frame of boxes) for (const box of frame) expect(overlapsQuote(box, W)).toBe(false);
        lanes.forEach((lane, index) => {
          expect(overlapsQuote(pointBox(index, lane, W, H, lane.rx, lane.ry, 0), W)).toBe(false);
        });
      });

      it('each of the three small shapes enters the clear oval at some point', () => {
        const entered = new Set<number>();
        boxes.forEach((frame) => frame.forEach((box, index) => {
          if (inside(box)) entered.add(index);
        }));
        for (const index of SMALL_SHAPES) expect(entered.has(index)).toBe(true);
      });

      it('at every step at least 2 shapes stay outside the clear oval', () => {
        for (const frame of boxes) {
          expect(frame.filter(inside).length).toBeLessThanOrEqual(2);
        }
      });

      it('rest points and path ends are in the blur, outside the clear oval', () => {
        lanes.forEach((lane, index) => {
          for (const [x, y] of [
            [lane.rx, lane.ry],
            [lane.x0, lane.y0],
            [lane.x2, lane.y2],
          ] as const) {
            expect(pointBox(index, lane, W, H, x, y, 0).d).toBeGreaterThanOrEqual(1);
          }
        });
      });
    });
  }
});

describe('welcome.css shape lanes: portrait (phones)', () => {
  for (const [W, H] of PORTRAIT_VIEWPORTS) {
    describe(`${W}x${H}`, () => {
      const lanes = lanesFor(W, H);
      const boxes = samples(W, H, lanes);

      it('no shape box touches the quote text at rest or at any time from 0 to 2 s', () => {
        for (const frame of boxes) for (const box of frame) expect(overlapsQuote(box, W)).toBe(false);
        lanes.forEach((lane, index) => {
          expect(overlapsQuote(pointBox(index, lane, W, H, lane.rx, lane.ry, 0), W)).toBe(false);
        });
      });

      it('no shape crosses the quote band: each lane stays above or below it', () => {
        for (const frame of boxes) for (const box of frame) expect(crossesBand(box)).toBe(false);
      });

      it('each of the three small shapes enters the clear oval, above and below the quote, at some point', () => {
        const entered = new Set<number>();
        boxes.forEach((frame) => frame.forEach((box, index) => {
          if (inside(box)) entered.add(index);
        }));
        for (const index of SMALL_SHAPES) expect(entered.has(index)).toBe(true);
      });

      it('at every step at least 2 shapes stay outside the clear oval', () => {
        for (const frame of boxes) {
          expect(frame.filter(inside).length).toBeLessThanOrEqual(2);
        }
      });

      it('rest points and path ends are in the blur, outside the clear oval', () => {
        lanes.forEach((lane, index) => {
          for (const [x, y] of [
            [lane.rx, lane.ry],
            [lane.x0, lane.y0],
            [lane.x2, lane.y2],
          ] as const) {
            expect(pointBox(index, lane, W, H, x, y, 0).d).toBeGreaterThanOrEqual(1);
          }
        });
      });
    });
  }
});

describe('welcome.css shape lanes: assets', () => {
  it('the four shape files the lanes use exist in public/brand/shapes', () => {
    const files = new Set(readdirSync(SHAPES_DIR).map(String));
    for (const file of SHAPE_FILES) expect(files.has(`${file}.svg`)).toBe(true);
  });
});
