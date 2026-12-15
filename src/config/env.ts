/**
 * What it is: reading and validating the environment variables (.env).
 * Why it exists: fail early, with a clear message, if some setting is wrong,
 *   instead of finding the problem in the middle of a request.
 * Used by: server.ts and the database scripts (reset/seed).
 */
import { existsSync } from 'node:fs';
import { z } from 'zod';

const ENV_FILE = '.env';

/** Minimum length of WORKSPACE_SECRET when per-user workspaces are on. */
export const WORKSPACE_SECRET_MIN_LENGTH = 32;

const envShape = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  /** Network address to listen on. The default is this computer only: the API has no sign-in. `0.0.0.0` opens it to the network. */
  HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_PATH: z.string().min(1).default('./data/app.db'),
  /** Folder with one database per user (per-user workspaces). Empty = off: the app uses DATABASE_PATH only. */
  WORKSPACES_DIR: z.string().default(''),
  /** HMAC secret that turns an email into a workspace file name. Required (32+ characters) when WORKSPACES_DIR is set. */
  WORKSPACE_SECRET: z.string().default(''),
  /** Google OAuth client id. Empty = sign-in off (local mode). Set = web mode: sign-in with Google. */
  GOOGLE_CLIENT_ID: z.string().default(''),
  /** Google OAuth client secret. Required when GOOGLE_CLIENT_ID is set. Never logged. */
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  /** Only accounts of this email domain can sign in (lowercase). */
  ALLOWED_EMAIL_DOMAIN: z
    .string()
    .min(1)
    .default('minders.io')
    .transform((value) => value.toLowerCase()),
  /** Public address of the web app, e.g. https://demo-pay.minders.io. Required when GOOGLE_CLIENT_ID is set. */
  PUBLIC_URL: z
    .string()
    .default('')
    .refine((value) => value === '' || isWebAddress(value), {
      message: 'PUBLIC_URL must be a web address starting with https:// or http://',
    }),
  /** Most workspaces (users' databases) kept at once. A new user past this gets a "full" page. */
  MAX_WORKSPACES: z.coerce.number().int().positive().default(30),
  /** Local test sign-in (skips Google). Empty = off. Only on a loopback http address, never with GOOGLE_CLIENT_ID. */
  DEV_LOGIN_EMAIL: z
    .string()
    .default('')
    .transform((value) => value.trim().toLowerCase()),
  /** Most AI questions (summary + chat) per workspace per day, in São Paulo time. Used only with AGENT_MODE=llm. */
  AGENT_DAILY_LIMIT: z.coerce.number().int().positive().default(30),
  ANTHROPIC_API_KEY: z.string().default(''),
  ANTHROPIC_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  /** OpenAI API key. With it (and/or ANTHROPIC_API_KEY) and AGENT_MODE=llm, the agents can use OpenAI. */
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_MODEL: z.string().min(1).default('gpt-4.1-mini'),
  AGENT_MODE: z.enum(['mock', 'llm']).default('mock'),
  /** Amplitude project key. Empty = dry run: events are built and printed, never sent. */
  AMPLITUDE_API_KEY: z.string().default(''),
  /** Amplitude AI key (Agent Analytics). Optional: empty = use AMPLITUDE_API_KEY, so agent events go to the same project. */
  AMPLITUDE_AI_API_KEY: z.string().default(''),
  /** true (default) = no vendor sends anything, even with keys. false = each vendor with a key sends for real. */
  DRY_RUN: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  /** true = the vendor SDKs and request logs run in debug mode (verbose SDK logs, request and response lines). */
  ANALYTICS_DEBUG: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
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
  /** live = quotes from the DummyJSON API on the welcome page | local = the six built-in quotes (no network). */
  QUOTES_MODE: z.enum(['live', 'local']).default('live'),
});

/** True for an http or https address that the URL parser accepts. */
function isWebAddress(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** The parsed URL, or null when the value is not a URL. */
function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** True when the value is an https address (the scheme is case-insensitive). False for '' or anything unparseable. */
export function isHttpsUrl(value: string): boolean {
  if (value === '') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** The rules of the local test sign-in: its address, the loopback address, and no Google at the same time. */
function checkDevLogin(value: Env, ctx: z.RefinementCtx<Env>): void {
  if (value.DEV_LOGIN_EMAIL === '') return;
  const domainSuffix = `@${value.ALLOWED_EMAIL_DOMAIN}`;
  const onDomain = value.DEV_LOGIN_EMAIL.endsWith(domainSuffix) && value.DEV_LOGIN_EMAIL.length > domainSuffix.length;
  if (!onDomain) {
    ctx.addIssue({ code: 'custom', path: ['DEV_LOGIN_EMAIL'], message: 'DEV_LOGIN_EMAIL must be an address of ALLOWED_EMAIL_DOMAIN' });
  }
  if (value.GOOGLE_CLIENT_ID !== '') {
    ctx.addIssue({
      code: 'custom',
      path: ['DEV_LOGIN_EMAIL'],
      message: 'DEV_LOGIN_EMAIL cannot be used together with GOOGLE_CLIENT_ID',
    });
  }
  for (const name of ['WORKSPACES_DIR', 'PUBLIC_URL'] as const) {
    if (value[name] === '') {
      ctx.addIssue({ code: 'custom', path: [name], message: `${name} is required when DEV_LOGIN_EMAIL is set` });
    }
  }
  const publicUrl = value.PUBLIC_URL === '' ? null : parseUrl(value.PUBLIC_URL);
  const isLoopbackHttp = publicUrl?.protocol === 'http:' && LOOPBACK_NAMES.has(publicUrl.hostname);
  if (value.PUBLIC_URL !== '' && !isLoopbackHttp) {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBLIC_URL'],
      message: 'PUBLIC_URL must be http://localhost or http://127.0.0.1 when DEV_LOGIN_EMAIL is set',
    });
  }
  // HOST decides who can reach the port: 0.0.0.0 or a LAN address would let other computers sign in without a password.
  if (!LOOPBACK_HOSTS.has(value.HOST.trim().toLowerCase())) {
    ctx.addIssue({ code: 'custom', path: ['HOST'], message: 'HOST must be a loopback address when DEV_LOGIN_EMAIL is set' });
  }
}

/** The host names of this computer, for the local test sign-in. */
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1']);
/** The listen addresses that only this computer can reach. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** The full rule set: the shape above, plus the rules that link settings. */
const envSchema = envShape.superRefine((value, ctx) => {
  // The messages name the setting only, never its value.
  // A public address without sign-in would open the whole app on that host, so it is refused.
  if (value.PUBLIC_URL !== '' && value.GOOGLE_CLIENT_ID === '' && value.DEV_LOGIN_EMAIL === '') {
    ctx.addIssue({
      code: 'custom',
      path: ['PUBLIC_URL'],
      message: 'PUBLIC_URL requires GOOGLE_CLIENT_ID or DEV_LOGIN_EMAIL (web mode needs sign-in)',
    });
  }
  checkDevLogin(value, ctx);
  if (value.WORKSPACES_DIR !== '' && value.WORKSPACE_SECRET.length < WORKSPACE_SECRET_MIN_LENGTH) {
    ctx.addIssue({
      code: 'custom',
      path: ['WORKSPACE_SECRET'],
      message: `WORKSPACE_SECRET must have at least ${WORKSPACE_SECRET_MIN_LENGTH} characters when WORKSPACES_DIR is set`,
    });
  }
  // Web mode (sign-in on): the client secret, the public address and the workspace folder are all needed.
  if (value.GOOGLE_CLIENT_ID !== '') {
    const required = [
      ['GOOGLE_CLIENT_SECRET', value.GOOGLE_CLIENT_SECRET],
      ['PUBLIC_URL', value.PUBLIC_URL],
      ['WORKSPACES_DIR', value.WORKSPACES_DIR],
    ] as const;
    for (const [name, current] of required) {
      if (current === '') {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: `${name} is required when GOOGLE_CLIENT_ID is set`,
        });
      }
    }
  }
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
  return parseEnv(process.env);
}

/** Validates a set of variables and fills in the defaults. Throws with the name of each wrong one. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid configuration in .env:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
