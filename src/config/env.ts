/**
 * What it is: reading and validating the environment variables (.env).
 * Why it exists: fail early, with a clear message, if some setting is wrong,
 *   instead of finding the problem in the middle of a request.
 * Used by: server.ts and the database scripts (reset/seed).
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';

const ENV_FILE = '.env';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_PATH: z.string().min(1).default('./data/app.db'),
  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  AGENT_MODE: z.enum(['mock', 'llm']).default('mock'),
});

/** Type with the settings already validated and converted (e.g., PORT becomes a number). */
export type Env = z.infer<typeof envSchema>;

/**
 * Loads the .env (if it exists) and validates the values.
 * Uses Node's built-in reader, no extra library: https://nodejs.org/api/process.html#processloadenvfilepath
 */
export function loadEnv(): Env {
  if (existsSync(ENV_FILE)) {
    process.loadEnvFile(ENV_FILE);
  }
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`Invalid configuration in .env:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
