/**
 * What it is: web controller of the "Cards" screen.
 * Why it exists: lists the account's cards and runs block/unblock/request card (POST + redirect).
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { CardService } from '../../services/CardService.ts';
import { CardsPage } from '../../views/pages/CardsPage.tsx';
import { noticeFor } from './notices.ts';
import { ensureOwnedBy } from './ownership.ts';

const MAX_LISTED_CARDS = 20;

export class CardWebController {
  constructor(private readonly cards: CardService) {}

  /** GET /cartoes */
  show(c: Context<WebEnv>, ok?: string) {
    const { t } = i18nOf(c);
    const { items } = this.cards.list({ accountId: c.get('session').account.id }, { page: 1, limit: MAX_LISTED_CARDS });
    return c.render(<CardsPage cards={items.map((card) => card.toJSON())} notice={noticeFor(t.cards.notices, ok)} />, {
      title: t.cards.title,
      nav: 'cards',
      signedIn: true,
    });
  }

  /** POST /cartoes — requests a virtual debit card. */
  issue(c: Context<WebEnv>) {
    this.cards.issue({ accountId: c.get('session').account.id, kind: 'DEBIT', isVirtual: true, brand: 'MASTERCARD' });
    return c.redirect('/cartoes?ok=emitido');
  }

  /** POST /cartoes/:id/bloquear and /desbloquear */
  changeStatus(c: Context<WebEnv>, id: string, status: 'ACTIVE' | 'BLOCKED') {
    ensureOwnedBy(c.get('session').account.id, this.cards.getById(id).accountId, 'Cartão', id);
    this.cards.update(id, { status });
    return c.redirect(`/cartoes?ok=${status === 'BLOCKED' ? 'bloqueado' : 'desbloqueado'}`);
  }
}
