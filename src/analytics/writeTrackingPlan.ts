/**
 * What it is: the `npm run tracking-plan` script — writes docs/TRACKING_PLAN.md.
 * Why it exists: keeps the readable plan in step with src/analytics/trackingPlan.ts.
 * Used by: you, from the terminal, after changing the tracking plan.
 */
import { writeFileSync } from 'node:fs';
import { renderTrackingPlan } from './renderTrackingPlan.ts';

const OUTPUT = new URL('../../docs/TRACKING_PLAN.md', import.meta.url);

writeFileSync(OUTPUT, renderTrackingPlan());
console.log('docs/TRACKING_PLAN.md updated');
