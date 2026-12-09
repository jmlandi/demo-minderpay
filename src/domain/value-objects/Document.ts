/**
 * What it is: Brazilian document — CPF (individual) or CNPJ (company) — already validated.
 * Why it exists: ensures no invalid CPF/CNPJ gets into the system and always stores digits only.
 * Used by: Customer entity and CustomerService.
 */
import type { CustomerType } from '../enums.ts';
import { ValidationError } from '../errors.ts';

const CPF_LENGTH = 11;
const CNPJ_LENGTH = 14;
/** Official weights for the CNPJ check-digit calculation. */
const CNPJ_FIRST_WEIGHTS = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_SECOND_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

export class Document {
  private constructor(
    readonly value: string,
    readonly type: CustomerType,
  ) {}

  /**
   * Creates a Document from the typed text (accepts dots, slashes and dashes).
   * The customer type defines whether we expect a CPF (PF) or a CNPJ (PJ).
   */
  static create(raw: string, customerType: CustomerType): Document {
    const digits = raw.replace(/\D/g, '');
    const isValid = customerType === 'PF' ? isValidCpf(digits) : isValidCnpj(digits);
    if (!isValid) {
      const label = customerType === 'PF' ? 'CPF' : 'CNPJ';
      throw new ValidationError('INVALID_DOCUMENT', `${label} inválido.`);
    }
    return new Document(digits, customerType);
  }

  /** Masked version to show on screen without exposing the whole number (e.g., ***.456.789-**). */
  masked(): string {
    if (this.type === 'PF') {
      return `***.${this.value.slice(3, 6)}.${this.value.slice(6, 9)}-**`;
    }
    return `**.${this.value.slice(2, 5)}.${this.value.slice(5, 8)}/${this.value.slice(8, 12)}-**`;
  }
}

/** All digits equal (e.g., 111.111.111-11) pass the math but are invalid. */
function hasAllSameDigits(digits: string): boolean {
  return /^(\d)\1*$/.test(digits);
}

/** Turns the weighted sum into the check digit ("modulo 11" rule). */
function checkDigitFromSum(sum: number): number {
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

function weightedSum(digits: string, weights: number[]): number {
  return weights.reduce((total, weight, index) => total + Number(digits[index]) * weight, 0);
}

/** CPF validation algorithm (two check digits). */
function isValidCpf(digits: string): boolean {
  if (digits.length !== CPF_LENGTH || hasAllSameDigits(digits)) return false;
  const firstWeights = [10, 9, 8, 7, 6, 5, 4, 3, 2];
  const secondWeights = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  const first = checkDigitFromSum(weightedSum(digits, firstWeights));
  const second = checkDigitFromSum(weightedSum(digits, secondWeights));
  return digits.endsWith(`${first}${second}`);
}

/** CNPJ validation algorithm (two check digits). */
function isValidCnpj(digits: string): boolean {
  if (digits.length !== CNPJ_LENGTH || hasAllSameDigits(digits)) return false;
  const first = checkDigitFromSum(weightedSum(digits, CNPJ_FIRST_WEIGHTS));
  const second = checkDigitFromSum(weightedSum(digits, CNPJ_SECOND_WEIGHTS));
  return digits.endsWith(`${first}${second}`);
}
