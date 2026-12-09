/**
 * What it is: customer API controller.
 * Why it exists: receives the already-validated HTTP request, calls the service and returns JSON.
 *   It has no business rules (the "S" in SOLID): if something needs deciding, the decision goes to the service.
 * Used by: routes/api.routes.ts.
 */
import type { Context } from 'hono';
import type { PageRequest } from '../../repositories/interfaces/Pagination.ts';
import type { CustomerService } from '../../services/CustomerService.ts';
import type { CreateCustomerBody, UpdateCustomerBody } from '../../validators/customer.validators.ts';
import { sendCreated, sendData, sendPage } from './responses.ts';

const HTTP_NO_CONTENT = 204;

export class CustomerApiController {
  constructor(private readonly customers: CustomerService) {}

  /** GET /customers */
  list(c: Context, page: PageRequest) {
    return sendPage(c, this.customers.list(page), page);
  }

  /** GET /customers/:id */
  get(c: Context, id: string) {
    return sendData(c, this.customers.getById(id));
  }

  /** POST /customers */
  create(c: Context, body: CreateCustomerBody) {
    return sendCreated(c, this.customers.create(body));
  }

  /** PATCH /customers/:id */
  update(c: Context, id: string, body: UpdateCustomerBody) {
    return sendData(c, this.customers.update(id, body));
  }

  /** DELETE /customers/:id — 204 with no body on success. */
  delete(c: Context, id: string) {
    this.customers.delete(id);
    return c.body(null, HTTP_NO_CONTENT);
  }
}
