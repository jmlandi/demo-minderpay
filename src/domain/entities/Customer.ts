/**
 * What it is: Customer entity — the person (PF) or company (PJ) that owns one or more accounts.
 * Why it exists: holds the customer rules (valid document, which fields can change).
 * Used by: CustomerService and the customer repository.
 */
import { randomUUID } from 'node:crypto';
import type { CustomerType } from '../enums.ts';
import { Document } from '../value-objects/Document.ts';

/** All of a customer's data, as stored. */
export interface CustomerProps {
  id: string;
  type: CustomerType;
  name: string;
  document: Document;
  email: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
}

/** Data needed to register a new customer. */
export interface NewCustomerInput {
  type: CustomerType;
  name: string;
  document: string;
  email: string;
  phone: string;
}

/** Fields that can be changed after registration (type and document are fixed). */
export interface CustomerChanges {
  name?: string;
  email?: string;
  phone?: string;
}

/** "Flat" customer format, used in API responses. */
export interface CustomerJson {
  id: string;
  type: CustomerType;
  name: string;
  document: string;
  email: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
}

export class Customer {
  private constructor(private props: CustomerProps) {}

  /** Registers a new customer: generates the id, validates the document and sets the dates. */
  static create(input: NewCustomerInput): Customer {
    const now = new Date().toISOString();
    return new Customer({
      id: randomUUID(),
      type: input.type,
      name: input.name,
      document: Document.create(input.document, input.type),
      email: input.email,
      phone: input.phone,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Rebuilds a customer that already exists in the database (no new id or dates). */
  static restore(props: CustomerProps): Customer {
    return new Customer(props);
  }

  get id(): string {
    return this.props.id;
  }

  get type(): CustomerType {
    return this.props.type;
  }

  get name(): string {
    return this.props.name;
  }

  get document(): Document {
    return this.props.document;
  }

  get email(): string {
    return this.props.email;
  }

  get phone(): string {
    return this.props.phone;
  }

  get createdAt(): string {
    return this.props.createdAt;
  }

  get updatedAt(): string {
    return this.props.updatedAt;
  }

  /** Changes name, email or phone. Missing fields stay as they are. */
  update(changes: CustomerChanges): void {
    this.props = {
      ...this.props,
      name: changes.name ?? this.props.name,
      email: changes.email ?? this.props.email,
      phone: changes.phone ?? this.props.phone,
      updatedAt: new Date().toISOString(),
    };
  }

  /** Converts to the API format. `JSON.stringify` calls this method automatically. */
  toJSON(): CustomerJson {
    return { ...this.props, document: this.props.document.value };
  }
}
