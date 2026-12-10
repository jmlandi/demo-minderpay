/**
 * What it is: the merchant's "Charge" screen (card machine / payment link style).
 * Why it exists: the merchant enters amount, payment method and installments and SEES the fee and the net
 *   before confirming. Below, the list of charges with the possible actions in each status.
 *   All without JavaScript: "Calculate" is a GET (only simulates); "Create" and the actions are POST + redirect.
 *   "Create" sends the amount already in cents (hidden field), so it doesn't depend on the language format.
 * Used by: ChargeWebController.
 */
import type { ClickId } from '../../analytics/trackingPlan.ts';
import type { ChargeJson } from '../../domain/entities/Charge.ts';
import { CHARGE_METHODS, type ChargeMethod, MAX_INSTALLMENTS } from '../../domain/enums.ts';
import type { ChargeQuote } from '../../services/ChargeService.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Chip, type ChipTone } from '../components/Chip.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Field } from '../components/Field.tsx';
import { Money } from '../components/Money.tsx';
import { useI18n } from '../useI18n.ts';

const STATUS_TONES: Record<ChargeJson['status'], ChipTone> = {
  PENDING: 'cyan',
  PAID: 'mint',
  CANCELED: 'neutral',
  REFUNDED: 'coral',
};
const INSTALLMENT_OPTIONS = Array.from({ length: MAX_INSTALLMENTS }, (_, index) => index + 1);

export interface ChargeFormValues {
  amount: string;
  method: ChargeMethod;
  installments: number;
  description: string;
}

/** Charge + idempotency keys already generated for the actions that move money. */
export interface ChargeListItem {
  charge: ChargeJson;
  actionKey: string;
}

export interface ChargesPageProps {
  form: ChargeFormValues;
  /** Present when the user clicked "Calculate" with valid data. */
  quote?: ChargeQuote;
  error?: string;
  charges: ChargeListItem[];
  notice?: string;
}

/** Full charges screen. */
export function ChargesPage(props: ChargesPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <h1 class="m-page-title m-display">{t.charges.title}</h1>
      {props.notice ? (
        <p class="m-notice" role="status">
          {props.notice}
        </p>
      ) : null}

      <form class="m-form" method="get" action="/charges">
        <Field
          name="amount"
          label={t.charges.amountLabel}
          value={props.form.amount}
          inputMode="decimal"
          placeholder={t.charges.amountPlaceholder}
          required
          error={props.error}
        />
        <fieldset class="m-choices">
          <legend class="m-field__label">{t.charges.method}</legend>
          {CHARGE_METHODS.map((method) => (
            <label class="m-choice">
              <input type="radio" name="method" value={method} checked={method === props.form.method} />
              <span class="m-choice__label">{t.labels.chargeMethods[method]}</span>
            </label>
          ))}
        </fieldset>
        <div class="m-field">
          <label class="m-field__label" for="field-installments">
            {t.charges.installments}
          </label>
          <select class="m-field__input" id="field-installments" name="installments">
            {INSTALLMENT_OPTIONS.map((count) => (
              <option value={String(count)} selected={count === props.form.installments}>
                {count}x
              </option>
            ))}
          </select>
        </div>
        <Field name="description" label={t.charges.description} value={props.form.description} maxLength={140} />
        <Button variant={props.quote ? 'secondary' : 'primary'} block track="charge_calculate">
          {t.charges.calculate}
        </Button>
      </form>

      {props.quote ? <QuoteCard form={props.form} quote={props.quote} /> : null}

      <h2 class="m-section-title">{t.charges.yours}</h2>
      {props.charges.length === 0 ? (
        <EmptyState title={t.charges.emptyTitle} description={t.charges.emptyDescription} />
      ) : (
        <ul class="m-charge-list">
          {props.charges.map((item) => (
            <ChargeRow item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Gross → fee → net summary, with the button that creates the charge. */
function QuoteCard({ form, quote }: { form: ChargeFormValues; quote: ChargeQuote }) {
  const { t } = useI18n();
  return (
    <Card variant="dark" eyebrow={`${t.labels.chargeMethods[form.method]} · ${form.installments}x`}>
      <dl class="m-quote">
        <div class="m-quote__row">
          <dt>{t.charges.saleAmount}</dt>
          <dd>
            <Money cents={quote.amountCents} />
          </dd>
        </div>
        <div class="m-quote__row">
          <dt>{t.charges.fee}</dt>
          <dd>
            <Money cents={quote.feeCents} direction="DEBIT" />
          </dd>
        </div>
        <div class="m-quote__row m-quote__row--total">
          <dt>{t.charges.youReceive}</dt>
          <dd>
            <Money cents={quote.netAmountCents} size="large" />
          </dd>
        </div>
      </dl>
      <form method="post" action="/charges">
        <input type="hidden" name="cents" value={String(quote.amountCents)} />
        <input type="hidden" name="method" value={form.method} />
        <input type="hidden" name="installments" value={String(form.installments)} />
        <input type="hidden" name="description" value={form.description} />
        <Button variant="primary" block track="charge_create">
          {t.charges.create}
        </Button>
      </form>
    </Card>
  );
}

/** A charge in the list, with the actions allowed in the current status. */
function ChargeRow({ item }: { item: ChargeListItem }) {
  const { t, fmt } = useI18n();
  const { charge, actionKey } = item;
  return (
    <li class="m-charge">
      <div class="m-charge__head">
        <span class="m-charge__title">{charge.description}</span>
        <Money cents={charge.amountCents} />
      </div>
      <div class="m-charge__meta">
        <Chip tone={STATUS_TONES[charge.status]}>{t.labels.chargeStatuses[charge.status]}</Chip>
        <span>
          {t.labels.chargeMethods[charge.method]} {charge.installments}x · {t.charges.net}{' '}
          <Money cents={charge.netAmountCents} /> · {fmt.dateTime(charge.createdAt)}
        </span>
      </div>
      {charge.status === 'PENDING' ? (
        <div class="m-charge__actions">
          <ActionForm
            action={`/charges/${charge.id}/pay`}
            idempotencyKey={actionKey}
            label={t.charges.pay}
            track="charge_pay"
            primary
          />
          <ActionForm action={`/charges/${charge.id}/cancel`} label={t.charges.cancel} track="charge_cancel" />
        </div>
      ) : null}
      {charge.status === 'PAID' ? (
        <div class="m-charge__actions">
          <ActionForm
            action={`/charges/${charge.id}/refund`}
            idempotencyKey={actionKey}
            label={t.charges.refund}
            track="charge_refund"
          />
        </div>
      ) : null}
    </li>
  );
}

function ActionForm(props: {
  action: string;
  label: string;
  track: ClickId;
  idempotencyKey?: string;
  primary?: boolean;
}) {
  return (
    <form method="post" action={props.action}>
      {props.idempotencyKey ? <input type="hidden" name="idempotencyKey" value={props.idempotencyKey} /> : null}
      <Button variant={props.primary ? 'primary' : 'secondary'} track={props.track}>
        {props.label}
      </Button>
    </form>
  );
}
