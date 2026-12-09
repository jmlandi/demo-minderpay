/**
 * What it is: tests of Pix key normalization and detection.
 */
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/domain/errors.ts';
import { PixKeyValue } from '../../../src/domain/value-objects/PixKeyValue.ts';
import { VALID_CNPJ, VALID_CPF } from '../../fixtures.ts';

describe('PixKeyValue', () => {
  it('normalizes email and phone', () => {
    expect(PixKeyValue.create('EMAIL', ' Ana@Example.COM ').value).toBe('ana@example.com');
    expect(PixKeyValue.create('PHONE', '(11) 98888-7777').value).toBe('+5511988887777');
    expect(PixKeyValue.create('PHONE', '+55 11 98888-7777').value).toBe('+5511988887777');
  });

  it('generates a value for a random key', () => {
    expect(PixKeyValue.create('RANDOM').value).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects invalid formats', () => {
    expect(() => PixKeyValue.create('EMAIL', 'sem-arroba')).toThrow(ValidationError);
    expect(() => PixKeyValue.create('PHONE', '123')).toThrow(ValidationError);
    expect(() => PixKeyValue.create('CPF', '123.456.789-00')).toThrow(ValidationError);
  });

  it('detects the type of the typed key', () => {
    expect(PixKeyValue.detect('ana@example.com').type).toBe('EMAIL');
    expect(PixKeyValue.detect(VALID_CPF).type).toBe('CPF');
    expect(PixKeyValue.detect(VALID_CNPJ).type).toBe('CNPJ');
    expect(PixKeyValue.detect('11988887777')).toMatchObject({ type: 'PHONE', value: '+5511988887777' });
    expect(PixKeyValue.detect('3F2504E0-4F89-41D3-9A0C-0305E82C3301').type).toBe('RANDOM');
  });
});
