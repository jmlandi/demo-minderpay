/**
 * What it is: shows an amount in reais from cents ("R$ 1.234,56" or, in English, "R$1,234.56").
 * Why it exists: currency formatting happens only in the View layer; this is the place.
 *   The CSS prevents a line break between "R$" and the number.
 * Used by: every screen that shows money.
 */
import { useI18n } from '../useI18n.ts';

export interface MoneyProps {
  cents: number;
  /** Shows "+" or "−" and colors according to the direction (money in/out). */
  direction?: 'CREDIT' | 'DEBIT';
  size?: 'body' | 'large' | 'display';
}

const SIGN = { CREDIT: '+ ', DEBIT: '− ' } as const;

/** Formatted money amount. */
export function Money({ cents, direction, size = 'body' }: MoneyProps) {
  const { fmt } = useI18n();
  const className = ['m-money', `m-money--${size}`, direction ? `m-money--${direction.toLowerCase()}` : '']
    .filter(Boolean)
    .join(' ');
  return (
    <span class={className}>
      {direction ? SIGN[direction] : ''}
      {fmt.money(cents)}
    </span>
  );
}
