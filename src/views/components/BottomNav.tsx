/**
 * What it is: bottom navigation bar (mobile banking app pattern).
 * Why it exists: quick access to the main areas, always in the same place.
 * Used by: AppLayout (only when someone is signed in).
 */
import type { ClickId } from '../../analytics/trackingPlan.ts';
import { useI18n } from '../useI18n.ts';

/** App areas shown in the bar. */
export type NavKey = 'home' | 'statement' | 'pix' | 'charges' | 'cards';

/** Address of each area (the label comes from the dictionary, by the same key). */
const ITEMS: { key: NavKey; href: string }[] = [
  { key: 'home', href: '/' },
  { key: 'statement', href: '/statement' },
  { key: 'pix', href: '/pix' },
  { key: 'charges', href: '/charges' },
  { key: 'cards', href: '/cards' },
];

export interface BottomNavProps {
  active?: NavKey;
}

/** Bottom bar with the current screen's item highlighted. */
export function BottomNav({ active }: BottomNavProps) {
  const { t } = useI18n();
  return (
    <nav class="m-bottom-nav" aria-label={t.nav.aria}>
      {ITEMS.map((item) => (
        <a
          class={`m-bottom-nav__item${item.key === active ? ' m-bottom-nav__item--active' : ''}`}
          href={item.href}
          aria-current={item.key === active ? 'page' : undefined}
          data-track={`nav_${item.key}` satisfies ClickId}
        >
          <span class="m-bottom-nav__dot" aria-hidden="true" />
          {t.nav[item.key]}
        </a>
      ))}
    </nav>
  );
}
