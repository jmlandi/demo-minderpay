/**
 * What it is: the value of a Pix key, already normalized (e.g., lowercase email, phone in the +55... format).
 * Why it exists: the same key can be typed in several ways ("(11) 98888-7777" or "+5511988887777");
 *   normalized, the lookup always finds the right account. Pix (Central Bank): https://www.bcb.gov.br/estabilidadefinanceira/pix
 * Used by: PixKey (key registration) and PixService (finding the destination of a transfer).
 */
import { randomUUID } from 'node:crypto';
import type { PixKeyType } from '../enums.ts';
import { ValidationError } from '../errors.ts';
import { Document } from './Document.ts';

const BRAZIL_COUNTRY_CODE = '55';
const LOCAL_PHONE_MIN_DIGITS = 10; // area code + landline
const LOCAL_PHONE_MAX_DIGITS = 11; // area code + mobile
const CPF_DIGITS = 11;
const CNPJ_DIGITS = 14;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PixKeyValue {
  private constructor(
    readonly type: PixKeyType,
    readonly value: string,
  ) {}

  /**
   * Creates the key from the type chosen by the user.
   * For RANDOM ("random key") the value is generated here and `raw` is ignored.
   */
  static create(type: PixKeyType, raw = ''): PixKeyValue {
    if (type === 'RANDOM') return new PixKeyValue('RANDOM', randomUUID());
    return new PixKeyValue(type, normalize(type, raw));
  }

  /**
   * Detects the type of a key typed on the transfer screen (like banking apps do):
   * has "@" → email; UUID format → random; 14 digits → CNPJ; 11 digits with a valid CPF → CPF;
   * other numbers → phone.
   */
  static detect(raw: string): PixKeyValue {
    const trimmed = raw.trim();
    if (trimmed.includes('@')) return new PixKeyValue('EMAIL', normalize('EMAIL', trimmed));
    if (UUID_PATTERN.test(trimmed)) return new PixKeyValue('RANDOM', trimmed.toLowerCase());
    if (trimmed.startsWith('+')) return new PixKeyValue('PHONE', normalize('PHONE', trimmed));

    const digits = trimmed.replace(/\D/g, '');
    if (digits.length === CNPJ_DIGITS) return new PixKeyValue('CNPJ', normalize('CNPJ', digits));
    if (digits.length === CPF_DIGITS && isValidCpf(digits)) return new PixKeyValue('CPF', digits);
    return new PixKeyValue('PHONE', normalize('PHONE', digits));
  }
}

/** Applies the format rule for each key type and returns the standardized value. */
function normalize(type: Exclude<PixKeyType, 'RANDOM'>, raw: string): string {
  switch (type) {
    case 'CPF':
      return Document.create(raw, 'PF').value;
    case 'CNPJ':
      return Document.create(raw, 'PJ').value;
    case 'EMAIL':
      return normalizeEmail(raw);
    case 'PHONE':
      return normalizePhone(raw);
  }
}

function normalizeEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) throw new ValidationError('INVALID_EMAIL_KEY', 'Chave Pix de e-mail inválida.');
  return email;
}

/** Phone always in international format: +55 + area code + number. */
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const local = digits.startsWith(BRAZIL_COUNTRY_CODE) && digits.length > LOCAL_PHONE_MAX_DIGITS
    ? digits.slice(BRAZIL_COUNTRY_CODE.length)
    : digits;
  if (local.length < LOCAL_PHONE_MIN_DIGITS || local.length > LOCAL_PHONE_MAX_DIGITS) {
    throw new ValidationError('INVALID_PHONE_KEY', 'Chave Pix de telefone inválida.');
  }
  return `+${BRAZIL_COUNTRY_CODE}${local}`;
}

function isValidCpf(digits: string): boolean {
  try {
    Document.create(digits, 'PF');
    return true;
  } catch {
    return false;
  }
}
