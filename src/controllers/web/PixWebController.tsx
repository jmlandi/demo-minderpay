/**
 * What it is: web controller of the Pix area — send flow (key → amount → confirm → receipt)
 *   and the "My keys" screen (create, replace and delete email keys).
 * Why it exists: validates each step and shows the error in the field itself, without losing what was typed.
 *   Actions that change data are POST and, on success, redirect (PRG pattern).
 * Used by: routes/web.routes.ts.
 */
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { DomainError, NotFoundError } from '../../domain/errors.ts';
import { Money } from '../../domain/value-objects/Money.ts';
import { translateError } from '../../i18n/errors.ts';
import { statusFor } from '../../middlewares/errorHandler.tsx';
import { i18nOf } from '../../middlewares/locale.ts';
import type { WebEnv } from '../../middlewares/session.ts';
import type { PixKeyService } from '../../services/PixKeyService.ts';
import type { PixRecipientPreview, PixService } from '../../services/PixService.ts';
import type { TransactionService } from '../../services/TransactionService.ts';
import { amountSchema, firstErrorMessage } from '../../validators/web.validators.ts';
import { PixAmountPage, PixConfirmPage, PixKeyPage, PixReceiptPage } from '../../views/pages/PixPages.tsx';
import { PixKeysPage } from '../../views/pages/PixKeysPage.tsx';
import { noticeFor } from './notices.ts';
import { ensureOwnedBy } from './ownership.ts';

const HTTP_BAD_REQUEST = 400;
const HTTP_UNPROCESSABLE = 422;

/** Layout props for the Pix screens (title in the request's language). */
function pageProps(title: string) {
  return { title, nav: 'pix', signedIn: true } as const;
}

export interface PixStepQuery {
  chave?: string;
  valor?: string;
  descricao?: string;
}

export class PixWebController {
  constructor(
    private readonly pix: PixService,
    private readonly pixKeys: PixKeyService,
    private readonly transactions: TransactionService,
  ) {}

  /** GET /pix — step 1 (with the "Test accounts" shortcut). */
  keyStep(c: Context<WebEnv>) {
    return c.render(<PixKeyPage demoRecipients={this.demoRecipients(c)} />, pageProps(i18nOf(c).t.pix.title));
  }

  /** GET /pix/valor?chave= — step 2 (or back to 1 if the key is invalid). */
  amountStep(c: Context<WebEnv>, query: PixStepQuery) {
    const page = pageProps(i18nOf(c).t.pix.title);
    const pixKey = query.chave?.trim() ?? '';
    const recipient = this.tryPreview(c, pixKey);
    if (!recipient.ok) {
      c.status(HTTP_BAD_REQUEST);
      return c.render(<PixKeyPage pixKey={pixKey} error={recipient.error} demoRecipients={this.demoRecipients(c)} />, page);
    }
    return c.render(
      <PixAmountPage
        pixKey={pixKey}
        recipient={recipient.value}
        balanceCents={c.get('session').account.balance.cents}
        amount={query.valor}
        description={query.descricao}
      />,
      page,
    );
  }

  /** GET /pix/confirmar?chave=&valor=&descricao= — step 3 (or back to 2 with the error). */
  confirmStep(c: Context<WebEnv>, query: PixStepQuery) {
    const { locale, t } = i18nOf(c);
    const page = pageProps(t.pix.title);
    const pixKey = query.chave?.trim() ?? '';
    const recipient = this.tryPreview(c, pixKey);
    if (!recipient.ok) return c.redirect('/pix');

    const amount = amountSchema(locale).safeParse(query.valor ?? '');
    if (!amount.success) {
      c.status(HTTP_BAD_REQUEST);
      return c.render(
        <PixAmountPage
          pixKey={pixKey}
          recipient={recipient.value}
          balanceCents={c.get('session').account.balance.cents}
          amount={query.valor}
          description={query.descricao}
          error={firstErrorMessage(amount.error, t)}
        />,
        page,
      );
    }
    return c.render(
      <PixConfirmPage
        pixKey={pixKey}
        recipient={recipient.value}
        amountCents={amount.data}
        amount={query.valor ?? ''}
        description={query.descricao?.trim() || t.pix.defaultDescription}
        idempotencyKey={randomUUID()}
      />,
      page,
    );
  }

  /**
   * POST /pix — sends (the amount arrives in cents, from the confirmation's hidden field).
   * A business error (e.g., insufficient balance) goes back to the confirmation with the translated message.
   */
  send(c: Context<WebEnv>, form: { chave: string; centavos: number; descricao?: string; idempotencyKey: string }) {
    const { account } = c.get('session');
    const { t, fmt } = i18nOf(c);
    const description = form.descricao ?? t.pix.defaultDescription;
    try {
      const sent = this.pix.transfer({
        fromAccountId: account.id,
        pixKey: form.chave,
        amount: Money.fromCents(form.centavos),
        description,
        idempotencyKey: form.idempotencyKey,
      });
      return c.redirect(`/pix/comprovante/${sent.id}`);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const recipient = this.tryPreview(c, form.chave);
      if (!recipient.ok) throw error;
      c.status(HTTP_UNPROCESSABLE);
      return c.render(
        <PixConfirmPage
          pixKey={form.chave}
          recipient={recipient.value}
          amountCents={form.centavos}
          amount={fmt.amountInput(form.centavos)}
          description={description}
          idempotencyKey={randomUUID()}
          error={translateError(error, t)}
        />,
        pageProps(t.pix.title),
      );
    }
  }

  /** GET /pix/comprovante/:id — only Pix sent by the account itself. */
  receipt(c: Context<WebEnv>, transactionId: string) {
    const transaction = this.transactions.getById(transactionId);
    ensureOwnedBy(c.get('session').account.id, transaction.accountId, 'Comprovante', transactionId);
    return c.render(<PixReceiptPage transaction={transaction.toJSON()} />, pageProps(i18nOf(c).t.pix.receiptTitle));
  }

  /** GET /pix/chaves — lists the account's keys. */
  keys(c: Context<WebEnv>, ok?: string) {
    const { t } = i18nOf(c);
    return c.render(this.keysPage(c, { notice: noticeFor(t.pixKeys.notices, ok) }), pageProps(t.pixKeys.title));
  }

  /** POST /pix/chaves — registers an email key. An error goes back to the field, with what was typed. */
  createKey(c: Context<WebEnv>, email: string) {
    try {
      this.pixKeys.register(c.get('session').account.id, { keyType: 'EMAIL', keyValue: email });
      return c.redirect('/pix/chaves?ok=criada');
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const { t } = i18nOf(c);
      c.status(statusFor(error));
      return c.render(
        this.keysPage(c, { draftEmail: email, createError: translateError(error, t) }),
        pageProps(t.pixKeys.title),
      );
    }
  }

  /** POST /pix/chaves/:id/trocar — replaces the email (deletes and creates, atomically). */
  replaceKey(c: Context<WebEnv>, id: string, email: string) {
    this.ensureOwnEmailKey(c, id);
    try {
      this.pixKeys.replace(id, { keyType: 'EMAIL', keyValue: email });
      return c.redirect('/pix/chaves?ok=trocada');
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      const { t } = i18nOf(c);
      c.status(statusFor(error));
      return c.render(
        this.keysPage(c, { error: t.pixKeys.replaceFailed(translateError(error, t)) }),
        pageProps(t.pixKeys.title),
      );
    }
  }

  /** POST /pix/chaves/:id/excluir */
  deleteKey(c: Context<WebEnv>, id: string) {
    this.ensureOwnEmailKey(c, id);
    this.pixKeys.remove(id);
    return c.redirect('/pix/chaves?ok=excluida');
  }

  private keysPage(c: Context<WebEnv>, extra: { draftEmail?: string; createError?: string; error?: string; notice?: string }) {
    const keys = this.pixKeys.listByAccount(c.get('session').account.id).map((key) => ({
      id: key.id,
      keyType: key.keyType,
      keyValue: key.keyValue,
    }));
    return <PixKeysPage keys={keys} {...extra} />;
  }

  /**
   * On the screens, only the account's own email keys can be changed (an interface scope decision;
   * the API still accepts all types). Anything else responds 404.
   */
  private ensureOwnEmailKey(c: Context<WebEnv>, id: string): void {
    const key = this.pixKeys.getById(id);
    ensureOwnedBy(c.get('session').account.id, key.accountId, 'Chave Pix', id);
    if (key.keyType !== 'EMAIL') throw new NotFoundError('Chave Pix', id);
  }

  private demoRecipients(c: Context<WebEnv>) {
    return this.pixKeys.listDemoRecipients(c.get('session').account.id);
  }

  /** Finds the recipient; a format error becomes a (translated) message for the field. */
  private tryPreview(
    c: Context<WebEnv>,
    pixKey: string,
  ): { ok: true; value: PixRecipientPreview } | { ok: false; error: string } {
    const { t } = i18nOf(c);
    if (!pixKey) return { ok: false, error: t.pix.missingKey };
    try {
      return { ok: true, value: this.pix.previewRecipient(pixKey) };
    } catch (error) {
      if (error instanceof DomainError) return { ok: false, error: translateError(error, t) };
      throw error;
    }
  }
}
