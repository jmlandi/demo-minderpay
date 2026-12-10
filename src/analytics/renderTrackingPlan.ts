/**
 * What it is: turns the tracking plan into a readable Markdown document.
 * Why it exists: people who don't read TypeScript (product, marketing, privacy) need the list of events too.
 *   Generating it means it can't drift from the code; a test fails when the file is out of date.
 * Used by: writeTrackingPlan.ts (`npm run tracking-plan`) and the governance test.
 */
import { z } from 'zod';
import {
  CLICK_IDS,
  DESTINATION_ROUTES,
  EVENT_CATEGORIES,
  type EventCategory,
  SCREENS,
  TRACKING_PLAN,
} from './trackingPlan.ts';

/** Longer lists are printed once, at the end of the document, instead of inside the table. */
const MAX_INLINE_VALUES = 13;

interface PropertySchema {
  type?: string;
  enum?: unknown[];
}

/** The whole document. */
export function renderTrackingPlan(): string {
  const providers = Object.entries(DESTINATION_ROUTES);
  const routing = [
    `| Category | ${providers.map(([name]) => name).join(' | ')} |`,
    `| --- | ${providers.map(() => ':---:').join(' | ')} |`,
    ...EVENT_CATEGORIES.map(
      (category) =>
        `| ${category} | ${providers.map(([, list]) => ((list as readonly EventCategory[]).includes(category) ? '✓' : '—')).join(' | ')} |`,
    ),
  ];

  const sections = EVENT_CATEGORIES.map((category) => {
    const rows = Object.entries(TRACKING_PLAN)
      .filter(([, entry]) => entry.category === category)
      .map(([name, entry]) => `| \`${name}\` | ${entry.description} | ${describeProperties(entry.properties)} |`);
    return [`### ${category}`, '', '| Event | When | Properties |', '| --- | --- | --- |', ...rows].join('\n');
  });

  return `# Tracking plan

> Generated from \`src/analytics/trackingPlan.ts\` by \`npm run tracking-plan\`. Edit that file, not this one.

## Rules

- Events are written by hand in the app. No vendor autocapture, and no vendor script in the browser.
- Properties are ids, amounts (in cents) and closed lists. Never CPF, email, name, phone, a Pix key or typed text.
- An event with a missing, unknown or invalid property is dropped and logged as \`analytics_rejected\`.
- Page views and clicks send a screen name and an element id, never the URL or the button text.
- Nothing is sent while \`DRY_RUN=true\` (the default) or while a provider has no key.

## Which provider gets what

${routing.join('\n')}

Amplitude shows \`accountId\` as the user id. Braze and AirBridge skip events that have no \`accountId\`.

## Events

A property marked \`?\` is optional.

${sections.join('\n\n')}

## Screens

${SCREENS.map((name) => `\`${name}\``).join(', ')}

## Click ids

${CLICK_IDS.map((name) => `\`${name}\``).join(', ')}

## How to change it

| To do this | Do this |
| --- | --- |
| Add an event | Add it to \`TRACKING_PLAN\`, then call \`analytics.track(...)\` in the service that does the action, after the data is saved |
| Track a new button | Add an id to \`CLICK_IDS\`, then put it on the element (\`track="..."\` or \`data-track="..."\`) |
| Track a new screen | Add a name to \`SCREENS\` and its path to \`src/analytics/screens.ts\` |
| Change what a provider gets | Edit its line in \`DESTINATION_ROUTES\` |
| Add a provider | Write a class with a \`track(event, properties)\` method (copy \`BrazeTracker.ts\`), add its line to \`DESTINATION_ROUTES\`, and pass it to \`GovernedTracker\` in \`analyticsWiring.ts\` |

After any change: \`npm run tracking-plan\`, then \`npm test\`.
`;
}

function describeProperties(schema: z.ZodType): string {
  const json = z.toJSONSchema(schema, { io: 'input' }) as {
    properties?: Record<string, PropertySchema>;
    required?: string[];
  };
  return Object.entries(json.properties ?? {})
    .map(([name, property]) => {
      const optional = json.required?.includes(name) ? '' : '?';
      return `\`${name}${optional}\` ${describeValue(name, property)}`;
    })
    .join('<br>');
}

function describeValue(name: string, property: PropertySchema): string {
  if (property.enum) {
    if (property.enum.length <= MAX_INLINE_VALUES) return `(${property.enum.join(', ')})`;
    return name === 'screen' ? '(a screen)' : '(a click id)';
  }
  if (property.type === 'boolean') return '(true/false)';
  if (property.type === 'integer') return name.endsWith('Cents') ? '(cents)' : '(number)';
  return name.endsWith('Id') ? '(id)' : '(code)';
}
