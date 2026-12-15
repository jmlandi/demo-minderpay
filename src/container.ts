/**
 * What it is: the "composition root" — the only place that creates the concrete classes and wires them together.
 * Why it exists: services depend on interfaces (the "D" in SOLID). Someone has to decide
 *   "the IAccountRepository interface will be SqliteAccountRepository" — that someone is this file.
 *   Assembly order: repositories → services → controllers. No injection framework: just `new`.
 * Used by: server.ts and the integration tests.
 */
import { AgentRunGuard } from './agents/AgentRunGuard.ts';
import { BalanceSummaryAgent } from './agents/BalanceSummaryAgent.ts';
import {
  type AgentConfig,
  createChatLlmClient,
  createLlmClient,
  DEFAULT_AGENT_CONFIG,
} from './agents/createLlmClient.ts';
import type { DailyQuota } from './agents/DailyQuota.ts';
import type { IChatLlmClient } from './agents/IChatLlmClient.ts';
import { MockChatLlmClient } from './agents/MockChatLlmClient.ts';
import { QuotaChatLlmClient, QuotaLlmClient } from './agents/QuotaLlmClient.ts';
import { StatementChatAgent } from './agents/StatementChatAgent.ts';
import type { ILlmClient } from './agents/ILlmClient.ts';
import { MockLlmClient } from './agents/MockLlmClient.ts';
import { type IAgentTelemetry, NoopAgentTelemetry } from './analytics/AgentTelemetry.ts';
import { ConsoleTracker } from './analytics/ConsoleTracker.ts';
import { GovernedTracker } from './analytics/GovernedTracker.ts';
import type { IAnalyticsTracker } from './analytics/IAnalyticsTracker.ts';
import { AccountApiController } from './controllers/api/AccountApiController.ts';
import { AgentApiController } from './controllers/api/AgentApiController.ts';
import { CardApiController } from './controllers/api/CardApiController.ts';
import { ChargeApiController } from './controllers/api/ChargeApiController.ts';
import { CustomerApiController } from './controllers/api/CustomerApiController.ts';
import { HealthApiController } from './controllers/api/HealthApiController.ts';
import { PixApiController } from './controllers/api/PixApiController.ts';
import { TransactionApiController } from './controllers/api/TransactionApiController.ts';
import { AgentWebController } from './controllers/web/AgentWebController.tsx';
import { CardWebController } from './controllers/web/CardWebController.tsx';
import { ChargeWebController } from './controllers/web/ChargeWebController.tsx';
import { EventWebController } from './controllers/web/EventWebController.ts';
import { HomeWebController } from './controllers/web/HomeWebController.tsx';
import { PixWebController } from './controllers/web/PixWebController.tsx';
import { SessionWebController } from './controllers/web/SessionWebController.tsx';
import { StatementWebController } from './controllers/web/StatementWebController.tsx';
import { WelcomeWebController } from './controllers/web/WelcomeWebController.tsx';
import type { DatabaseConnection } from './database/connection.ts';
import { LocalQuoteSource } from './quotes/LocalQuoteSource.ts';
import type { IQuoteSource } from './quotes/IQuoteSource.ts';
import { optionalSession, requireSession } from './middlewares/session.ts';
import { SqliteAccountRepository } from './repositories/sqlite/SqliteAccountRepository.ts';
import { SqliteCardPurchaseRepository, SqliteCardRepository } from './repositories/sqlite/SqliteCardRepository.ts';
import { SqliteChatRepository } from './repositories/sqlite/SqliteChatRepository.ts';
import { SqliteChargeRepository } from './repositories/sqlite/SqliteChargeRepository.ts';
import { SqliteCustomerRepository } from './repositories/sqlite/SqliteCustomerRepository.ts';
import { SqlitePixKeyRepository } from './repositories/sqlite/SqlitePixKeyRepository.ts';
import { SqliteTransactionRepository } from './repositories/sqlite/SqliteTransactionRepository.ts';
import { SqliteUnitOfWork } from './repositories/sqlite/SqliteUnitOfWork.ts';
import { AccountService } from './services/AccountService.ts';
import { BalanceInsightsService } from './services/BalanceInsightsService.ts';
import { CardService } from './services/CardService.ts';
import { ChargeService } from './services/ChargeService.ts';
import { CustomerService } from './services/CustomerService.ts';
import { createDefaultFeeRegistry } from './services/fees/index.ts';
import { LedgerService } from './services/LedgerService.ts';
import { PixKeyService } from './services/PixKeyService.ts';
import { PixService } from './services/PixService.ts';
import { QuoteService } from './services/QuoteService.ts';
import { TransactionService } from './services/TransactionService.ts';

/** External dependencies the container receives (swappable in tests). */
export interface ContainerOptions {
  db: DatabaseConnection;
  analytics?: IAnalyticsTracker;
  /** Agent mode (mock/llm), key and model — they come from .env. */
  agent?: AgentConfig;
  /** Lets tests inject a fake LLM. */
  llmClient?: ILlmClient;
  /** Same, for the statement agent. */
  chatLlmClient?: IChatLlmClient;
  /** Agent turn telemetry (Amplitude or nothing). Defaults to nothing. */
  telemetry?: IAgentTelemetry;
  /** Quote source for the welcome page. Defaults to the local list, so tests and the seed never use the network. */
  quoteSource?: IQuoteSource;
  /** Daily cap on AI calls for this workspace. Applies only when agent.mode is 'llm'. */
  llmQuota?: DailyQuota;
}

export type Container = ReturnType<typeof createContainer>;
export type ApiControllers = Container['api'];
export type WebControllers = Container['web'];

/** Builds the app's whole object graph. */
export function createContainer({
  db,
  analytics = new GovernedTracker({ amplitude: new ConsoleTracker() }),
  agent = DEFAULT_AGENT_CONFIG,
  llmClient = createLlmClient(agent),
  chatLlmClient,
  telemetry = new NoopAgentTelemetry(),
  quoteSource = new LocalQuoteSource(),
  llmQuota,
}: ContainerOptions) {
  const capped = llmQuota !== undefined && agent.mode === 'llm';
  // 1) Repositories: the only classes that speak SQL.
  const customerRepository = new SqliteCustomerRepository(db);
  const accountRepository = new SqliteAccountRepository(db);
  const transactionRepository = new SqliteTransactionRepository(db);
  const pixKeyRepository = new SqlitePixKeyRepository(db);
  const cardRepository = new SqliteCardRepository(db);
  const cardPurchaseRepository = new SqliteCardPurchaseRepository(db);
  const chargeRepository = new SqliteChargeRepository(db);
  const unitOfWork = new SqliteUnitOfWork(db);
  const chatRepository = new SqliteChatRepository(db);

  // 2) Services: receive the repositories as interfaces.
  const customerService = new CustomerService(customerRepository, accountRepository);
  const accountService = new AccountService(accountRepository, customerRepository, analytics);
  const ledgerService = new LedgerService(accountRepository, transactionRepository, unitOfWork, analytics);
  const transactionService = new TransactionService(transactionRepository, accountRepository);
  const pixKeyService = new PixKeyService(pixKeyRepository, accountRepository, customerRepository, unitOfWork, analytics);
  const pixService = new PixService(
    accountRepository,
    customerRepository,
    pixKeyRepository,
    ledgerService,
    unitOfWork,
    analytics,
  );
  const cardService = new CardService(
    cardRepository,
    cardPurchaseRepository,
    accountRepository,
    customerRepository,
    ledgerService,
    unitOfWork,
    analytics,
  );
  // "O" in SOLID: fees come from registered strategies, one per payment method.
  const chargeService = new ChargeService(
    chargeRepository,
    accountRepository,
    ledgerService,
    unitOfWork,
    createDefaultFeeRegistry(),
    analytics,
  );

  // Agent: numbers from BalanceInsightsService; text from the LLM, with the mock as backup.
  const insightsService = new BalanceInsightsService(accountRepository, transactionRepository, chargeRepository);
  const summaryLlm = capped && llmQuota ? new QuotaLlmClient(llmClient, llmQuota) : llmClient;
  const balanceSummaryAgent = new BalanceSummaryAgent(
    insightsService,
    summaryLlm,
    new MockLlmClient(),
    analytics,
    undefined,
    telemetry,
  );
  // The statement client keeps each conversation's provider in the chat repository.
  const chatBase = chatLlmClient ?? createChatLlmClient(agent, chatRepository);
  const chatLlm = capped && llmQuota ? new QuotaChatLlmClient(chatBase, llmQuota) : chatBase;
  const statementChatAgent = new StatementChatAgent(
    insightsService,
    chatRepository,
    chatLlm,
    new MockChatLlmClient(),
    analytics,
    undefined,
    telemetry,
  );

  // One agent run per account and kind at a time. The container is one workspace, so the guard is too.
  const agentRunGuard = new AgentRunGuard();

  // Welcome page quotes: the live source, with the local list as the fallback.
  const quotes = new QuoteService(quoteSource, new LocalQuoteSource());

  // 3) Controllers: receive the services.
  return {
    /** Used by app.ts to record page views. */
    analytics,
    /** Lets one chat answer and one summary per account run at a time. */
    agentRunGuard,
    services: {
      customers: customerService,
      accounts: accountService,
      ledger: ledgerService,
      transactions: transactionService,
      pixKeys: pixKeyService,
      pix: pixService,
      cards: cardService,
      charges: chargeService,
      insights: insightsService,
      agent: balanceSummaryAgent,
      statementChat: statementChatAgent,
      quotes,
    },
    api: {
      health: new HealthApiController(),
      customers: new CustomerApiController(customerService),
      accounts: new AccountApiController(accountService),
      transactions: new TransactionApiController(transactionService, ledgerService),
      pix: new PixApiController(pixKeyService, pixService),
      cards: new CardApiController(cardService),
      charges: new ChargeApiController(chargeService),
      agent: new AgentApiController(balanceSummaryAgent, statementChatAgent),
    },
    web: {
      // Session middleware: protects the screens that require sign-in.
      auth: requireSession(customerService, accountService),
      // Same, for routes that work signed in or out.
      maybeAuth: optionalSession(customerService, accountService),
      session: new SessionWebController(customerService, accountService, analytics),
      events: new EventWebController(analytics),
      home: new HomeWebController(transactionService),
      statement: new StatementWebController(transactionService, statementChatAgent, agentRunGuard),
      pix: new PixWebController(pixService, pixKeyService, transactionService),
      charges: new ChargeWebController(chargeService),
      cards: new CardWebController(cardService),
      agent: new AgentWebController(balanceSummaryAgent, agentRunGuard),
      welcome: new WelcomeWebController(quotes),
    },
  };
}
