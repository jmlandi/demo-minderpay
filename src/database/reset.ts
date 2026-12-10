/**
 * What it is: the `npm run db:reset` script — deletes the local database and recreates the tables from scratch.
 * Why it exists: get back to a clean state during the demo or development.
 * Used by: you, from the terminal.
 */
import { loadEnv } from '../config/env.ts';
import { openDatabase } from './connection.ts';
import { deleteDatabaseFiles } from './files.ts';
import { runMigrations } from './migrate.ts';

const env = loadEnv();
deleteDatabaseFiles(env.DATABASE_PATH);
const db = openDatabase(env.DATABASE_PATH);
const applied = runMigrations(db);
db.close();
console.log(`Database recreated at ${env.DATABASE_PATH}. Migrations applied: ${applied.join(', ')}`);
