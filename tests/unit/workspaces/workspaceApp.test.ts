/**
 * What it is: tests of how a new workspace is set up (migrations, demo data, app).
 * Why it exists: a workspace must start with the demo data exactly once and answer requests like the main app.
 * Used by: `npm test`.
 */
import { describe, expect, it } from 'vitest';
import { IN_MEMORY, openDatabase } from '../../../src/database/connection.ts';
import { createWorkspaceApp } from '../../../src/workspaces/workspaceApp.ts';

describe('createWorkspaceApp', () => {
  it('seeds the demo data once and answers the health check', async () => {
    const db = openDatabase(IN_MEMORY);
    const app = createWorkspaceApp(db, { allowedHosts: ['localhost'] });

    const customers = () => (db.prepare('SELECT COUNT(*) AS n FROM customers').get() as { n: number }).n;
    expect(customers()).toBe(2);

    const response = await app.fetch(new Request('http://localhost/api/health', { headers: { host: 'localhost' } }));
    expect(response.status).toBe(200);

    createWorkspaceApp(db, { allowedHosts: ['localhost'] });
    expect(customers()).toBe(2);
    db.close();
  });
});
