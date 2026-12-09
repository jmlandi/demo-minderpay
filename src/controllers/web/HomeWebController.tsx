/**
 * What it is: web controller of the home screen.
 * Why it exists: fetches the balance and recent transactions and hands them to HomePage.
 * Used by: routes/web.routes.ts.
 */
import type { Context } from 'hono';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { TransactionService } from '../../services/TransactionService.ts';
import { firstName } from '../../views/format.ts';
import { HomePage } from '../../views/pages/HomePage.tsx';

const RECENT_TRANSACTIONS = 3;

export class HomeWebController {
  constructor(private readonly transactions: TransactionService) {}

  /** GET / */
  show(c: Context<WebEnv>) {
    const { customer, account } = c.get('session');
    const recent = this.transactions.statement(account.id, {}, { page: 1, limit: RECENT_TRANSACTIONS });
    return c.render(
      <HomePage
        firstName={firstName(customer.name)}
        balanceCents={account.balance.cents}
        branch={account.branch}
        accountNumber={account.number}
        recentTransactions={recent.items.map((transaction) => transaction.toJSON())}
      />,
      { title: i18nOf(c).t.home.title, nav: 'home', signedIn: true },
    );
  }
}
