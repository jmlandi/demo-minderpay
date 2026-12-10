/**
 * What it is: home screen — highlighted balance, shortcuts, recent transactions and the agent card.
 * Why it exists: it's the app's "front door", with one main action per block.
 *   The hide-balance button works without JavaScript: a checkbox + a CSS rule.
 *   The agent card leads to the conversation with the statement (Statement's "Chat" tab).
 * Used by: HomeWebController.
 */
import type { TransactionJson } from '../../domain/entities/Transaction.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Money } from '../components/Money.tsx';
import { TransactionItem } from '../components/TransactionItem.tsx';
import { useI18n } from '../useI18n.ts';

export interface HomePageProps {
  firstName: string;
  balanceCents: number;
  branch: string;
  accountNumber: string;
  recentTransactions: TransactionJson[];
}

/** Shortcuts: address + text key in the dictionary. */
const SHORTCUTS = [
  { href: '/pix', key: 'pix', track: 'shortcut_pix' },
  { href: '/cobrar', key: 'charges', track: 'shortcut_charges' },
  { href: '/cartoes', key: 'cards', track: 'shortcut_cards' },
] as const;

/** Home screen content. */
export function HomePage(props: HomePageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <p class="m-greeting">{t.home.greeting(props.firstName)}</p>

      <section class="m-balance">
        {/* Hide balance without JS: the checkbox sits before the amount and the CSS hides it when checked. */}
        <input class="m-balance__toggle" type="checkbox" id="hide-balance" />
        <div class="m-balance__head">
          <span class="m-balance__label">{t.home.balanceLabel}</span>
          <label class="m-balance__toggle-label" for="hide-balance" data-track="home_balance_toggle">
            <span class="m-balance__toggle-hide">{t.home.hide}</span>
            <span class="m-balance__toggle-show">{t.home.show}</span>
          </label>
        </div>
        <p class="m-balance__value">
          <span class="m-balance__amount">
            <Money cents={props.balanceCents} size="display" />
          </span>
          <span class="m-balance__mask" aria-hidden="true">
            R$ ••••
          </span>
        </p>
        <p class="m-balance__account">
          {t.home.account(props.branch, props.accountNumber)}
        </p>
      </section>

      <nav class="m-shortcuts" aria-label={t.home.shortcutsAria}>
        {SHORTCUTS.map((shortcut) => (
          <a class="m-shortcuts__item" href={shortcut.href} data-track={shortcut.track}>
            <span class="m-shortcuts__label">{t.home.shortcuts[shortcut.key].label}</span>
            <span class="m-shortcuts__hint">{t.home.shortcuts[shortcut.key].hint}</span>
          </a>
        ))}
      </nav>

      <Card eyebrow={t.home.recent}>
        {props.recentTransactions.length === 0 ? (
          <EmptyState title={t.home.emptyTitle} description={t.home.emptyDescription} />
        ) : (
          <ul class="m-transaction-list">
            {props.recentTransactions.map((transaction) => (
              <TransactionItem transaction={transaction} />
            ))}
          </ul>
        )}
        <Button href="/extrato" variant="ghost" track="home_full_statement">
          {t.home.fullStatement}
        </Button>
      </Card>

      {/* Statement agent CTA (the conversation lives on the Statement screen). */}
      <Card variant="narrative" eyebrow={t.home.agentEyebrow}>
        <p class="m-agent-teaser__title">{t.home.agentTitle}</p>
        <p class="m-agent-teaser__text">{t.home.agentText}</p>
        <Button href="/extrato?aba=conversar" variant="primary" track="home_agent_cta">
          {t.home.agentCta}
        </Button>
      </Card>
    </div>
  );
}
