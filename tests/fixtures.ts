/**
 * What it is: sample data reused across tests (valid documents, default customer).
 * Why it exists: avoid repeating "magic" CPFs/CNPJs in every test file.
 * Used by: unit and integration tests.
 */
import type { NewCustomerInput } from '../src/domain/entities/Customer.ts';

/** CPFs and CNPJ with valid check digits (generated for testing, they belong to no one). */
export const VALID_CPF = '529.982.247-25';
export const OTHER_VALID_CPF = '111.444.777-35';
export const VALID_CNPJ = '11.222.333/0001-81';

/** Builds a sample PF customer; pass `overrides` to change any field. */
export function personInput(overrides: Partial<NewCustomerInput> = {}): NewCustomerInput {
  return {
    type: 'PF',
    name: 'Ana Teste',
    document: VALID_CPF,
    email: 'ana@example.com',
    phone: '11988887777',
    ...overrides,
  };
}
