/**
 * What it is: the Pix flow screens — 1) key → 2) amount → 3) confirm → receipt.
 * Why it exists: one decision per screen (banking app pattern). Steps 1–3 use GET with the data
 *   in the URL (they don't move anything); only "Confirm" does a POST, with an Idempotency-Key in a hidden field:
 *   clicking twice doesn't send two Pix. The POST carries the amount already in cents (it doesn't depend on the language).
 * Used by: PixWebController.
 */
import type { TransactionJson } from '../../domain/entities/Transaction.ts';
import type { PixRecipientPreview } from '../../services/PixService.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Chip } from '../components/Chip.tsx';
import { Field } from '../components/Field.tsx';
import { Money } from '../components/Money.tsx';
import { Stepper } from '../components/Stepper.tsx';
import { Tabs } from '../components/Tabs.tsx';
import { useI18n } from '../useI18n.ts';

const MAX_DESCRIPTION_LENGTH = 140;

/** Pix area tabs: send or manage your own keys. */
export function PixTabs({ active }: { active: 'send' | 'keys' }) {
  const { t } = useI18n();
  return (
    <Tabs
      label={t.pix.tabsAria}
      items={[
        { href: '/pix', label: t.pix.tabSend, active: active === 'send', track: 'pix_tab_send' },
        { href: '/pix/chaves', label: t.pix.tabKeys, active: active === 'keys', track: 'pix_tab_keys' },
      ]}
    />
  );
}

/** Key of another demo account (testing shortcut). */
export interface DemoRecipientView {
  keyValue: string;
  holderName: string;
}

/** Who receives: name + key type + whether it's at this bank. */
function RecipientSummary({ recipient }: { recipient: PixRecipientPreview }) {
  const { t } = useI18n();
  const name = recipient.name ?? t.pix.externalRecipient;
  return (
    <div class="m-recipient">
      <span class="m-recipient__avatar" aria-hidden="true">
        {name.charAt(0)}
      </span>
      <span class="m-recipient__body">
        <span class="m-recipient__name">{name}</span>
        <span class="m-recipient__meta">
          {t.labels.pixKeyTypes[recipient.keyType]} · {recipient.keyValue}
        </span>
      </span>
      <Chip tone={recipient.isInternal ? 'mint' : 'cyan'}>{recipient.isInternal ? t.pix.internal : t.pix.external}</Chip>
    </div>
  );
}

export interface PixKeyPageProps {
  pixKey?: string;
  error?: string;
  /** Email keys of the other demo accounts, to transfer with one click. */
  demoRecipients?: DemoRecipientView[];
}

/** Step 1: who to? */
export function PixKeyPage({ pixKey, error, demoRecipients = [] }: PixKeyPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <PixTabs active="send" />
      <Stepper steps={t.pix.steps} current={0} />
      <h1 class="m-page-title m-display">{t.pix.keyHeading}</h1>
      <form class="m-form" method="get" action="/pix/valor">
        <Field
          name="chave"
          label={t.pix.keyLabel}
          value={pixKey}
          placeholder={t.pix.keyPlaceholder}
          hint={t.pix.keyHint}
          error={error}
          required
          autofocus
        />
        <Button variant="primary" block track="pix_continue">
          {t.pix.continue}
        </Button>
      </form>
      {demoRecipients.length > 0 ? (
        <section class="m-stack m-demo-recipients">
          <h2 class="m-section-title">{t.pix.demoTitle}</h2>
          <p class="m-text-muted">{t.pix.demoHint}</p>
          <ul class="m-demo-recipients__list">
            {demoRecipients.map((recipient) => (
              <li>
                <a
                  class="m-demo-recipients__item"
                  href={`/pix/valor?chave=${encodeURIComponent(recipient.keyValue)}`}
                  data-track="pix_demo_recipient"
                >
                  <span class="m-recipient__avatar" aria-hidden="true">
                    {recipient.holderName.charAt(0)}
                  </span>
                  <span class="m-recipient__body">
                    <span class="m-recipient__name">{recipient.holderName}</span>
                    <span class="m-recipient__meta">{recipient.keyValue}</span>
                  </span>
                  <span class="m-demo-recipients__arrow" aria-hidden="true">
                    →
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export interface PixAmountPageProps {
  pixKey: string;
  recipient: PixRecipientPreview;
  balanceCents: number;
  amount?: string;
  description?: string;
  error?: string;
}

/** Step 2: how much? */
export function PixAmountPage(props: PixAmountPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <Stepper steps={t.pix.steps} current={1} />
      <h1 class="m-page-title m-display">{t.pix.amountHeading}</h1>
      <RecipientSummary recipient={props.recipient} />
      <form class="m-form" method="get" action="/pix/confirmar">
        <input type="hidden" name="chave" value={props.pixKey} />
        <Field
          name="valor"
          label={t.pix.amountLabel}
          value={props.amount}
          inputMode="decimal"
          placeholder={t.pix.amountPlaceholder}
          error={props.error}
          required
          autofocus
        />
        <p class="m-field__hint">
          {t.pix.available} <Money cents={props.balanceCents} />
        </p>
        <Field
          name="descricao"
          label={t.pix.messageLabel}
          value={props.description}
          maxLength={MAX_DESCRIPTION_LENGTH}
        />
        <Button variant="primary" block track="pix_review">
          {t.pix.review}
        </Button>
      </form>
      <Button href="/pix" variant="ghost" track="pix_change_key">
        {t.pix.changeKey}
      </Button>
    </div>
  );
}

export interface PixConfirmPageProps {
  pixKey: string;
  recipient: PixRecipientPreview;
  amountCents: number;
  amount: string;
  description: string;
  idempotencyKey: string;
  error?: string;
}

/** Step 3: confirm. The only step that moves money (POST). */
export function PixConfirmPage(props: PixConfirmPageProps) {
  const { t } = useI18n();
  const backHref = `/pix/valor?chave=${encodeURIComponent(props.pixKey)}&valor=${encodeURIComponent(props.amount)}`;
  return (
    <div class="m-stack">
      <Stepper steps={t.pix.steps} current={2} />
      <h1 class="m-page-title m-display">{t.pix.confirmHeading}</h1>
      <Card variant="dark" eyebrow={t.pix.youWillSend}>
        <p class="m-confirm__amount">
          <Money cents={props.amountCents} size="display" />
        </p>
        <p class="m-confirm__description">{props.description}</p>
      </Card>
      <RecipientSummary recipient={props.recipient} />
      {props.error ? (
        <p class="m-alert" role="alert">
          {props.error}
        </p>
      ) : null}
      <form class="m-form" method="post" action="/pix">
        <input type="hidden" name="chave" value={props.pixKey} />
        <input type="hidden" name="centavos" value={String(props.amountCents)} />
        <input type="hidden" name="descricao" value={props.description} />
        <input type="hidden" name="idempotencyKey" value={props.idempotencyKey} />
        <Button variant="primary" block track="pix_confirm">
          {t.pix.send}
        </Button>
      </form>
      <Button href={backHref} variant="ghost" track="pix_change_amount">
        {t.pix.changeAmount}
      </Button>
    </div>
  );
}

export interface PixReceiptPageProps {
  transaction: TransactionJson;
}

/** Receipt (after the POST redirect — reloading the page doesn't resend the Pix). */
export function PixReceiptPage({ transaction }: PixReceiptPageProps) {
  const { t, fmt } = useI18n();
  return (
    <div class="m-stack">
      <Stepper steps={t.pix.steps} current={t.pix.steps.length} />
      <Card variant="dark" eyebrow={t.pix.sent}>
        <p class="m-confirm__amount">
          <Money cents={transaction.amountCents} size="display" />
        </p>
        <p class="m-confirm__description">{t.pix.to(transaction.counterpartyName ?? t.pix.externalRecipient)}</p>
      </Card>
      <dl class="m-receipt">
        <div class="m-receipt__row">
          <dt>{t.pix.date}</dt>
          <dd>{fmt.dateTime(transaction.createdAt)}</dd>
        </div>
        <div class="m-receipt__row">
          <dt>{t.pix.message}</dt>
          <dd>{transaction.description}</dd>
        </div>
        <div class="m-receipt__row">
          <dt>{t.pix.balanceAfter}</dt>
          <dd>
            <Money cents={transaction.balanceAfterCents} />
          </dd>
        </div>
        <div class="m-receipt__row">
          <dt>{t.pix.identifier}</dt>
          <dd class="m-receipt__id">{transaction.id}</dd>
        </div>
      </dl>
      <Button href="/" variant="primary" block track="pix_back_home">
        {t.pix.backHome}
      </Button>
    </div>
  );
}
