/**
 * What it is: the "Cards" screen — lists the cards (only the last 4 digits) and allows blocking/unblocking.
 * Why it exists: the most common action in a banking app is "block the lost card" — one tap.
 * Used by: CardWebController.
 */
import type { CardJson } from '../../domain/entities/Card.ts';
import { Button } from '../components/Button.tsx';
import { Chip } from '../components/Chip.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Money } from '../components/Money.tsx';
import { useI18n } from '../useI18n.ts';

export interface CardsPageProps {
  cards: CardJson[];
  notice?: string;
}

/** List of cards with the block action. */
export function CardsPage({ cards, notice }: CardsPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <h1 class="m-page-title m-display">{t.cards.title}</h1>
      {notice ? (
        <p class="m-notice" role="status">
          {notice}
        </p>
      ) : null}
      {cards.length === 0 ? (
        <EmptyState title={t.cards.emptyTitle} description={t.cards.emptyDescription}>
          <form method="post" action="/cartoes">
            <Button variant="primary" track="card_request">
              {t.cards.request}
            </Button>
          </form>
        </EmptyState>
      ) : (
        <ul class="m-card-list">
          {cards.map((card) => (
            <CardRow card={card} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CardRow({ card }: { card: CardJson }) {
  const { t } = useI18n();
  const isBlocked = card.status === 'BLOCKED';
  return (
    <li class={`m-payment-card${isBlocked ? ' m-payment-card--blocked' : ''}`}>
      <div class="m-payment-card__face">
        <span class="m-payment-card__kind">
          {card.kind === 'CREDIT' ? t.cards.credit : t.cards.debit} · {card.isVirtual ? t.cards.virtual : t.cards.physical}
        </span>
        <span class="m-payment-card__number">•••• {card.last4}</span>
        <span class="m-payment-card__footer">
          <span>{card.holderName}</span>
          <span>{card.brand}</span>
        </span>
      </div>
      <div class="m-payment-card__details">
        <Chip tone={card.status === 'ACTIVE' ? 'mint' : 'coral'}>{t.labels.cardStatuses[card.status]}</Chip>
        {card.availableLimitCents !== null && card.limitCents !== null ? (
          <span class="m-payment-card__limit">
            {t.cards.available} <Money cents={card.availableLimitCents} /> {t.cards.of} <Money cents={card.limitCents} />
          </span>
        ) : (
          <span class="m-payment-card__limit">{t.cards.usesBalance}</span>
        )}
      </div>
      {card.status === 'CANCELED' ? null : (
        <form method="post" action={`/cartoes/${card.id}/${isBlocked ? 'desbloquear' : 'bloquear'}`}>
          <Button
            variant={isBlocked ? 'primary' : 'secondary'}
            track={isBlocked ? 'card_unblock' : 'card_block'}
            block
          >
            {isBlocked ? t.cards.unblock : t.cards.block}
          </Button>
        </form>
      )}
    </li>
  );
}
