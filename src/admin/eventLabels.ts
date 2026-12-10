/**
 * What it is: the Portuguese label of each tracked event, shown in the "O que é" column of the "Guia" tab.
 * Why it exists: the admin panel is in Portuguese, while the descriptions in TRACKING_PLAN are English.
 *   Typed by the event union, so an event added to the plan without a label fails the typecheck.
 * Used by: `src/admin/AdminPages.tsx` (GuidePage).
 */
import type { AnalyticsEvent } from '../analytics/IAnalyticsTracker.ts';

/** Portuguese label of each tracked event (short, for the guide table). */
export const EVENT_LABEL_PT: Record<AnalyticsEvent, string> = {
  page_viewed: 'Tela aberta',
  element_clicked: 'Botão ou link clicado',
  signed_in: 'Cliente entrou na conta',
  signed_out: 'Cliente saiu da conta',
  language_changed: 'Idioma da tela trocado',
  account_created: 'Conta aberta',
  account_status_changed: 'Conta bloqueada, desbloqueada ou encerrada',
  pix_sent: 'Pix enviado',
  pix_received: 'Pix recebido de outra conta do banco',
  pix_failed: 'Pix recusado',
  pix_key_created: 'Chave Pix cadastrada',
  pix_key_deleted: 'Chave Pix removida',
  deposit_made: 'Depósito feito',
  transaction_reversed: 'Transação estornada',
  charge_created: 'Cobrança criada pelo lojista',
  charge_paid: 'Cobrança paga',
  charge_canceled: 'Cobrança pendente cancelada',
  charge_refunded: 'Cobrança paga devolvida',
  card_purchase_made: 'Compra feita com cartão',
  card_issued: 'Cartão emitido',
  card_status_changed: 'Cartão bloqueado, desbloqueado ou cancelado',
  card_limit_changed: 'Limite do cartão alterado',
  agent_summary_requested: 'Resumo de saldo pedido',
  statement_agent_question_asked: 'Pergunta feita no chat do extrato',
};
