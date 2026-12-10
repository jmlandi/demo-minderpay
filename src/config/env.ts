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
  /** Amplitude project key. Empty = dry run: events are built and printed, never sent. */
  AMPLITUDE_API_KEY: z.string().default(''),
  /** Amplitude data region of the project. */
  AMPLITUDE_SERVER_ZONE: z.enum(['US', 'EU']).default('US'),
  /** Braze REST API key (users.track permission). Empty = dry run. */
  BRAZE_API_KEY: z.string().default(''),
  /** Braze REST endpoint of the workspace's instance (see Braze's API basics page). */
  BRAZE_REST_ENDPOINT: z.string().url().default('https://rest.iad-01.braze.com'),
  /** AirBridge API token. Empty = dry run. */
  AIRBRIDGE_API_TOKEN: z.string().default(''),
  /** AirBridge app name (its unique id). */
  AIRBRIDGE_APP_NAME: z.string().default(''),
  /** Package name of the demo app that AirBridge attributes the events to. */
  AIRBRIDGE_PACKAGE_NAME: z.string().default('com.minders.pay.demo'),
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
