/**
 * What it is: the `npm run db:seed` script — fills the database with demo data.
 * Why it exists: open the app with a story to tell already (see seedDemo.ts for the data itself).
 * Used by: you, from the terminal, right after `npm run db:reset`.
 */
import { loadEnv } from '../config/env.ts';
import { openDatabase } from './connection.ts';
import { runMigrations } from './migrate.ts';
import { seedDemoData, type SeedSummary } from './seedDemo.ts';

/** Prints the seed result for the terminal. */
function printSummary(summary: SeedSummary): void {
  const { personal, business } = summary;
  console.log(`
Seed done (last ${summary.days} days).
  ${personal.name} (PF): ${personal.entries} entries · balance ${personal.balance}
    per month: ${personal.perMonth}
  ${business.name} (PJ): ${business.entries} entries · balance ${business.balance} · highlighted pending charge: ${summary.pendingDescription}
    per month: ${business.perMonth}
  Events skipped for lack of balance: ${summary.skipped}
`);
}

const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
runMigrations(db);

const summary = seedDemoData(db);
if (summary === null) {
  console.log('The database already has data. Run `npm run db:reset` before the seed.');
} else {
  printSummary(summary);
}
db.close();
