/**
 * What it is: tests of the Document Value Object (CPF/CNPJ).
 * Why it exists: ensure only documents with correct check digits get in.
 */
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/domain/errors.ts';
import { Document } from '../../../src/domain/value-objects/Document.ts';
import { VALID_CNPJ, VALID_CPF } from '../../fixtures.ts';

describe('Document', () => {
  it('accepts a valid masked CPF and stores digits only', () => {
    expect(Document.create(VALID_CPF, 'PF').value).toBe('52998224725');
  });

  it('accepts a valid CNPJ', () => {
    expect(Document.create(VALID_CNPJ, 'PJ').value).toBe('11222333000181');
  });

  it('rejects a wrong check digit and repeated sequences', () => {
    expect(() => Document.create('529.982.247-26', 'PF')).toThrow(ValidationError);
    expect(() => Document.create('111.111.111-11', 'PF')).toThrow(ValidationError);
    expect(() => Document.create('11.222.333/0001-82', 'PJ')).toThrow(ValidationError);
  });

  it('rejects a CPF when the customer is PJ', () => {
    expect(() => Document.create(VALID_CPF, 'PJ')).toThrow(ValidationError);
  });

  it('masks the document for display', () => {
    expect(Document.create(VALID_CPF, 'PF').masked()).toBe('***.982.247-**');
  });
});
