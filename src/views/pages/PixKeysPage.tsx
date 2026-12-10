/**
 * What it is: the "My keys" screen — lists the account's Pix keys and allows creating, replacing and deleting
 *   EMAIL keys (CPF/CNPJ keys are shown read-only).
 * Why it exists: to receive a Pix, the account needs a key; this is where the user manages them.
 *   "Replace" uses HTML <details>: opens the form without JavaScript.
 * Used by: PixWebController.
 */
import type { PixKeyType } from '../../domain/enums.ts';
import { Button } from '../components/Button.tsx';
import { Chip } from '../components/Chip.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { Field } from '../components/Field.tsx';
import { useI18n } from '../useI18n.ts';
import { PixTabs } from './PixPages.tsx';

export interface PixKeyView {
  id: string;
  keyType: PixKeyType;
  keyValue: string;
}

export interface PixKeysPageProps {
  keys: PixKeyView[];
  /** Value typed in the "new key" field (sent back when there's an error). */
  draftEmail?: string;
  /** Error of the create form. */
  createError?: string;
  /** Replace/delete error, shown at the top. */
  error?: string;
  notice?: string;
}

/** List of keys + new email key form. */
export function PixKeysPage(props: PixKeysPageProps) {
  const { t } = useI18n();
  return (
    <div class="m-stack">
      <PixTabs active="keys" />
      <h1 class="m-page-title m-display">{t.pixKeys.title}</h1>
      <p class="m-text-muted">{t.pixKeys.intro}</p>
      {props.notice ? (
        <p class="m-notice" role="status">
          {props.notice}
        </p>
      ) : null}
      {props.error ? (
        <p class="m-alert" role="alert">
          {props.error}
        </p>
      ) : null}

      {props.keys.length === 0 ? (
        <EmptyState title={t.pixKeys.emptyTitle} description={t.pixKeys.emptyDescription} />
      ) : (
        <ul class="m-key-list">
          {props.keys.map((key) => (
            <KeyRow pixKey={key} />
          ))}
        </ul>
      )}

      <form class="m-form" method="post" action="/pix/chaves">
        <Field
          name="email"
          label={t.pixKeys.newLabel}
          type="email"
          inputMode="email"
          value={props.draftEmail}
          placeholder={t.pixKeys.placeholder}
          error={props.createError}
          required
        />
        <Button variant="primary" block track="pix_key_create">
          {t.pixKeys.create}
        </Button>
      </form>
    </div>
  );
}

function KeyRow({ pixKey }: { pixKey: PixKeyView }) {
  const { t } = useI18n();
  const isEmail = pixKey.keyType === 'EMAIL';
  return (
    <li class="m-key">
      <div class="m-key__head">
        <Chip tone={isEmail ? 'cyan' : 'neutral'}>{t.labels.pixKeyTypes[pixKey.keyType]}</Chip>
        <span class="m-key__value">{pixKey.keyValue}</span>
      </div>
      {isEmail ? (
        <div class="m-key__actions">
          <details class="m-key__edit">
            <summary class="m-key__edit-toggle" data-track="pix_key_edit">{t.pixKeys.edit}</summary>
            <form class="m-form m-key__edit-form" method="post" action={`/pix/chaves/${pixKey.id}/trocar`}>
              <Field name="email" label={t.pixKeys.newEmail} type="email" inputMode="email" value={pixKey.keyValue} required />
              <Button variant="primary" track="pix_key_save">
                {t.pixKeys.save}
              </Button>
            </form>
          </details>
          <form method="post" action={`/pix/chaves/${pixKey.id}/excluir`}>
            <Button variant="ghost" track="pix_key_delete">
              {t.pixKeys.remove}
            </Button>
          </form>
        </div>
      ) : (
        <p class="m-key__readonly">{t.pixKeys.readonly}</p>
      )}
    </li>
  );
}
