/**
 * What it is: builds the full app with an in-memory SQLite database for integration tests.
 * Why it exists: test route → controller → service → repository → real SQL,
 *   without opening a network port or touching the development database.
 * Used by: files in tests/integration/.
 */
import { createApp } from '../../src/app.ts';
import { type ContainerOptions, createContainer } from '../../src/container.ts';
import { IN_MEMORY, openDatabase } from '../../src/database/connection.ts';
import { runMigrations } from '../../src/database/migrate.ts';
import { FakeTracker } from '../fakes/FakeTracker.ts';

/** Creates a new, isolated app (each test gets a clean database). Options swap what the container receives, such as the LLM clients. */
export function createTestApp(options: Partial<Omit<ContainerOptions, 'db'>> = {}) {
  const db = openDatabase(IN_MEMORY);
  runMigrations(db);
  const analytics = new FakeTracker();
  const container = createContainer({ db, analytics, ...options });
  const app = createApp(container);

  /**
   * Shortcut for JSON requests: `request('POST', '/api/customers', { ... })`.
   * Pass `idempotencyKey` on routes that move money.
   */
  async function request(method: string, path: string, body?: unknown, idempotencyKey?: string) {
    const headers: Record<string, string> = { host: 'localhost:3000' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    const response = await app.request(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  return { app, db, analytics, container, request };
}

/** Creates a customer with an open account via the API and returns the account id. */
export async function createCustomerWithAccount(
  request: ReturnType<typeof createTestApp>['request'],
  customer: object,
): Promise<string> {
  const created = await request('POST', '/api/customers', customer);
  const account = await request('POST', '/api/accounts', { customerId: created.body.data.id });
  return account.body.data.id as string;
}
