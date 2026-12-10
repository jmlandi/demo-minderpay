/**
 * What it is: tests that every tracked event has a non-empty Portuguese label for the "Guia" tab.
 * Why it exists: the guide shows the labels in Portuguese; an empty cell would hide what an event means.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { EVENT_LABEL_PT } from '../../../src/admin/eventLabels.ts';
import { TRACKING_PLAN } from '../../../src/analytics/trackingPlan.ts';

describe('guide event labels', () => {
  it('every tracked event has a non-empty Portuguese label', () => {
    for (const name of Object.keys(TRACKING_PLAN) as Array<keyof typeof TRACKING_PLAN>) {
      expect(EVENT_LABEL_PT[name].trim(), name).not.toBe('');
    }
  });

  it('there is no label for an event that the plan does not track', () => {
    expect(Object.keys(EVENT_LABEL_PT).sort()).toEqual(Object.keys(TRACKING_PLAN).sort());
  });
});
