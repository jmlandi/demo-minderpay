/**
 * What it is: customer business rules (register, change, delete).
 * Why it exists: keeps the decisions ("does the document already exist?", "can it be deleted?") outside HTTP and SQL.
 *   Service Layer pattern: https://martinfowler.com/eaaCatalog/serviceLayer.html
 * Used by: customer controllers (API and web).
 */
import {
  Customer,
  type CustomerChanges,
  type NewCustomerInput,
} from '../domain/entities/Customer.ts';
import { ConflictError, NotFoundError } from '../domain/errors.ts';
import { Document } from '../domain/value-objects/Document.ts';
import type { IAccountRepository } from '../repositories/interfaces/IAccountRepository.ts';
import type { ICustomerRepository } from '../repositories/interfaces/ICustomerRepository.ts';
import type { Page, PageRequest } from '../repositories/interfaces/Pagination.ts';

export class CustomerService {
  // "D" in SOLID: we receive interfaces; container.ts chooses the concrete implementation.
  constructor(
    private readonly customers: ICustomerRepository,
    private readonly accounts: IAccountRepository,
  ) {}

  /** Lists customers in pages. */
  list(page: PageRequest): Page<Customer> {
    return this.customers.list(page);
  }

  /** Finds a customer or throws NotFoundError. */
  getById(id: string): Customer {
    const customer = this.customers.findById(id);
    if (!customer) throw new NotFoundError('Cliente', id);
    return customer;
  }

  /** Registers a customer. The document must be valid and not exist in the system yet. */
  create(input: NewCustomerInput): Customer {
    const document = Document.create(input.document, input.type);
    if (this.customers.findByDocument(document.value)) {
      throw new ConflictError('DOCUMENT_ALREADY_EXISTS', 'Já existe um cliente com este documento.');
    }
    const customer = Customer.create(input);
    this.customers.insert(customer);
    return customer;
  }

  /** Changes the name, email or phone of an existing customer. */
  update(id: string, changes: CustomerChanges): Customer {
    const customer = this.getById(id);
    customer.update(changes);
    this.customers.update(customer);
    return customer;
  }

  /**
   * Deletes a customer. Blocked if they have an open account (close it first) or closed
   * accounts — in that case the old statement must keep pointing to someone.
   */
  delete(id: string): void {
    this.getById(id);
    const accounts = this.accounts.listByCustomer(id);
    if (accounts.some((account) => account.isOpen())) {
      throw new ConflictError('CUSTOMER_HAS_OPEN_ACCOUNT', 'Encerre as contas do cliente antes de excluí-lo.');
    }
    if (accounts.length > 0) {
      throw new ConflictError('CUSTOMER_HAS_HISTORY', 'Cliente com histórico de contas não pode ser excluído.');
    }
    this.customers.delete(id);
  }
}
