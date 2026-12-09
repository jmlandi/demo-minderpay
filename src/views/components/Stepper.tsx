/**
 * What it is: step indicator ("1 Key · 2 Amount · 3 Confirm").
 * Why it exists: in multi-screen flows (Pix), shows where the user is and how much is left.
 * Used by: Pix flow pages.
 */
import { useI18n } from '../useI18n.ts';

export interface StepperProps {
  steps: string[];
  /** Index of the current step (0 = first). Use `steps.length` for "all done". */
  current: number;
}

/** Ordered list of steps with the current one highlighted. */
export function Stepper({ steps, current }: StepperProps) {
  const { t } = useI18n();
  return (
    <ol class="m-stepper" aria-label={t.stepperAria}>
      {steps.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'current' : 'todo';
        return (
          <li class={`m-stepper__step m-stepper__step--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span class="m-stepper__number">{String(index + 1).padStart(2, '0')}</span>
            {step}
          </li>
        );
      })}
    </ol>
  );
}
