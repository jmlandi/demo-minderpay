/**
 * What it is: builds real services on top of in-memory repositories, with two customers and accounts ready.
 * Why it exists: avoid repeating 15 lines of "new" in every service unit test.
 * Used by: unit tests of LedgerService, PixService and PixKeyService.
 */
import { Account } from '../../src/domain/entities/Account.ts';
import { Customer } from '../../src/domain/entities/Customer.ts';
import { BalanceInsightsService } from '../../src/services/BalanceInsightsService.ts';
import { CardService } from '../../src/services/CardService.ts';
import { ChargeService } from '../../src/services/ChargeService.ts';
import { createDefaultFeeRegistry } from '../../src/services/fees/index.ts';
import { LedgerService } from '../../src/services/LedgerService.ts';
import { PixKeyService } from '../../src/services/PixKeyService.ts';
import { PixService } from '../../src/services/PixService.ts';
import { TransactionService } from '../../src/services/TransactionService.ts';
import { personInput, OTHER_VALID_CPF, VALID_CNPJ } from '../fixtures.ts';
import { FakeTracker } from './FakeTracker.ts';
import { ImmediateUnitOfWork } from './ImmediateUnitOfWork.ts';
import { InMemoryAccountRepository } from './InMemoryAccountRepository.ts';
import {
  InMemoryCardPurchaseRepository,
  InMemoryCardRepository,
  InMemoryChargeRepository,
} from './InMemoryCardRepository.ts';
import { InMemoryCustomerRepository } from './InMemoryCustomerRepository.ts';
import { InMemoryPixKeyRepository } from './InMemoryPixKeyRepository.ts';
import { InMemoryTransactionRepository } from './InMemoryTransactionRepository.ts';

/** `now` fixes BalanceInsightsService's clock (for period tests); without it, the real clock is used. */
export function createFakeWorld(now?: Date) {
  const customers = new InMemoryCustomerRepository();
  const accounts = new InMemoryAccountRepository();
  const transactions = new InMemoryTransactionRepository();
  const pixKeys = new InMemoryPixKeyRepository();
  const cards = new InMemoryCardRepository();
  const cardPurchases = new InMemoryCardPurchaseRepository();
  const charges = new InMemoryChargeRepository();
  const unitOfWork = new ImmediateUnitOfWork();
  const tracker = new FakeTracker();

  const ledger = new LedgerService(accounts, transactions, unitOfWork, tracker);
  const transactionService = new TransactionService(transactions, accounts);
  const pixKeyService = new PixKeyService(pixKeys, accounts, customers, unitOfWork, tracker);
  const pix = new PixService(accounts, customers, pixKeys, ledger, unitOfWork, tracker);
  const cardService = new CardService(cards, cardPurchases, accounts, customers, ledger, unitOfWork, tracker);
  const insights = new BalanceInsightsService(accounts, transactions, charges, () => now ?? new Date());
  const chargeService = new ChargeService(charges, accounts, ledger, unitOfWork, createDefaultFeeRegistry(), tracker);

  // Two customers with an open account: an individual and a merchant.
  const person = Customer.create(personInput({ name: 'Ana', document: OTHER_VALID_CPF }));
  const merchant = Customer.create(personInput({ type: 'PJ', name: 'Loja', document: VALID_CNPJ }));
  customers.insert(person);
  customers.insert(merchant);
  const personAccount = Account.open(person.id, '000001-1');
  const merchantAccount = Account.open(merchant.id, '000002-2');
  accounts.insert(personAccount);
  accounts.insert(merchantAccount);

  return {
    repositories: { customers, accounts, transactions, pixKeys, cards, cardPurchases, charges },
    services: {
      ledger,
      transactions: transactionService,
      pixKeys: pixKeyService,
      pix,
      cards: cardService,
      charges: chargeService,
      insights,
    },
    tracker,
    person,
    merchant,
    personAccount,
    merchantAccount,
  };
}
