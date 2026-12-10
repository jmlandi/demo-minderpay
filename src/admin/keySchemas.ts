/**
 * What it is: the rules for the admin "Chaves" form: which hosts, names and secret shapes are accepted.
 * Why it exists: a per-user key is typed into a web form, so it is checked before it is kept in memory.
 *   An empty field means "keep the current value"; the Braze endpoint allow-list stops events from going anywhere else.
 * Used by: admin/adminRoutes.tsx (POST /admin/chaves), admin/AdminService.ts.
 */
import { z } from 'zod';

/** Braze REST hosts only: rest.<cluster>.braze.com or .braze.eu, over https. */
const BRAZE_ENDPOINT = /^https:\/\/rest\.[a-z0-9-]+\.braze\.(com|eu)$/;
/** AirBridge app name: letters, digits, _ and -, up to 64. */
const AIRBRIDGE_APP_NAME = /^[a-z0-9_-]{1,64}$/i;
/** AirBridge package name: letters, digits, dots, _ and -, up to 128. */
const AIRBRIDGE_PACKAGE = /^[A-Za-z0-9._-]{1,128}$/;
/** A key: printable ASCII with no spaces, 1 to 256 characters. */
const SECRET_KEY = /^[\x21-\x7e]{1,256}$/;

/** A secret field: empty keeps the current key; otherwise it must look like a key. */
const secret = z
  .string()
  .trim()
  .refine((value) => value === '' || SECRET_KEY.test(value), 'secret shape');

/** The "Chaves" form. Every field is optional; an empty field keeps its current value. */
export const keysFormSchema = z.object({
  amplitudeApiKey: secret,
  amplitudeAiApiKey: secret,
  /** US or EU; empty keeps the current region. */
  amplitudeServerZone: z.enum(['US', 'EU', '']),
  brazeApiKey: secret,
  brazeEndpoint: z
    .string()
    .trim()
    .refine((value) => value === '' || BRAZE_ENDPOINT.test(value), 'braze endpoint'),
  airbridgeApiToken: secret,
  airbridgeAppName: z
    .string()
    .trim()
    .refine((value) => value === '' || AIRBRIDGE_APP_NAME.test(value), 'airbridge app'),
  airbridgePackageName: z
    .string()
    .trim()
    .refine((value) => value === '' || AIRBRIDGE_PACKAGE.test(value), 'airbridge package'),
});

/** The parsed "Chaves" form. */
export type KeysForm = z.infer<typeof keysFormSchema>;
