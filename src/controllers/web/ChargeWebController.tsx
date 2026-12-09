/**
 * What it is: web controller of the "Charge" screen.
 * Why it exists: builds the form with the fee simulation (GET) and runs the actions (POST + redirect).
 * Used by: routes/web.routes.ts.
 */
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import type { z } from 'zod';
import { DomainError } from '../../domain/errors.ts';
import { translateError } from '../../i18n/errors.ts';
import type { Messages } from '../../i18n/index.ts';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { ChargeQuote, ChargeService } from '../../services/ChargeService.ts';
import { chargeCreateFormSchema, chargeQuoteSchema, firstErrorMessage } from '../../validators/web.validators.ts';
import { type ChargeFormValues, ChargesPage } from '../../views/pages/ChargesPage.tsx';
import { noticeFor } from './notices.ts';
import { ensureOwnedBy } from './ownership.ts';

const MAX_LISTED_CHARGES = 20;
const HTTP_BAD_REQUEST = 400;

export interface ChargeQuery {
  valor?: string;
  metodo?: string;
  parcelas?: string;
  descricao?: string;
  ok?: string;
}

export class ChargeWebController {
  constructor(private readonly charges: ChargeService) {}

  /** GET /cobrar — form, simulation (when there's an amount) and list. */
  show(c: Context<WebEnv>, query: ChargeQuery) {
    const { locale, t } = i18nOf(c);
    const schema = chargeQuoteSchema(locale);
    const form = toFormValues(query, schema, t);
    let quote: ChargeQuote | undefined;
    let error: string | undefined;

    if (query.valor !== undefined) {
      const parsed = schema.safeParse(query);
      if (!parsed.success) error = firstErrorMessage(parsed.error, t);
      else {
        try {
          quote = this.charges.quote({
            amountCents: parsed.data.valor,
            method: parsed.data.metodo,
            installments: parsed.data.parcelas,
          });
        } catch (caught) {
          if (!(caught instanceof DomainError)) throw caught;
          error = translateError(caught, t);
        }
      }
      if (error) c.status(HTTP_BAD_REQUEST);
    }

    const { account } = c.get('session');
    const { items } = this.charges.list({ accountId: account.id }, { page: 1, limit: MAX_LISTED_CHARGES });
    // Each action that moves money gets its Idempotency-Key at render time: double click = 1 operation.
    const charges = items.map((charge) => ({ charge: charge.toJSON(), actionKey: randomUUID() }));
    return c.render(
      <ChargesPage form={form} quote={quote} error={error} charges={charges} notice={noticeFor(t.charges.notices, query.ok)} />,
      { title: t.charges.title, nav: 'charges', signedIn: true },
    );
  }

  /** POST /cobrar — the amount arrives in cents (hidden field of the simulation card). */
  create(c: Context<WebEnv>, form: z.infer<typeof chargeCreateFormSchema>) {
    this.charges.create(c.get('session').account.id, {
      amountCents: form.centavos,
      method: form.metodo,
      installments: form.parcelas,
      description: form.descricao ?? i18nOf(c).t.charges.defaultDescription,
    });
    return c.redirect('/cobrar?ok=criada');
  }

  /** POST /cobrar/:id/pagar — simulates the buyer paying. */
  pay(c: Context<WebEnv>, id: string, idempotencyKey: string) {
    this.ensureOwned(c, id);
    this.charges.pay(id, idempotencyKey);
    return c.redirect('/cobrar?ok=paga');
  }

  /** POST /cobrar/:id/cancelar */
  cancel(c: Context<WebEnv>, id: string) {
    this.ensureOwned(c, id);
    this.charges.cancel(id);
    return c.redirect('/cobrar?ok=cancelada');
  }

  /** POST /cobrar/:id/reembolsar */
  refund(c: Context<WebEnv>, id: string, idempotencyKey: string) {
    this.ensureOwned(c, id);
    this.charges.refund(id, idempotencyKey);
    return c.redirect('/cobrar?ok=reembolsada');
  }

  private ensureOwned(c: Context<WebEnv>, id: string): void {
    ensureOwnedBy(c.get('session').account.id, this.charges.getById(id).accountId, 'Cobrança', id);
  }
}

/** Form values from the URL, with friendly defaults. */
function toFormValues(query: ChargeQuery, schema: ReturnType<typeof chargeQuoteSchema>, t: Messages): ChargeFormValues {
  const method = schema.shape.metodo.safeParse(query.metodo);
  const installments = schema.shape.parcelas.safeParse(query.parcelas);
  return {
    amount: query.valor ?? '',
    method: method.success ? method.data : 'PIX',
    installments: installments.success ? installments.data : 1,
    description: query.descricao ?? t.charges.defaultDescription,
  };
}
