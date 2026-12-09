/**
 * What it is: the statement agent in "demo mode" — understands simple questions by keywords.
 * Why it exists: the chat works without an API key (AGENT_MODE=mock) and is the backup when Claude fails.
 *   It recognizes: balance, "how much did I spend/receive on X" (category or name), largest expense, latest entries
 *   and summary; the period comes from "week", "month", "30 days" or "all". Otherwise, it explains what it can do.
 *   It understands words in Portuguese AND English (the question can come in either); the answer comes out
 *   in the screen's language. The numbers come from the same toolbox Claude uses.
 * Used by: StatementChatAgent.
 */
import type { TransactionCategory, TransactionDirection } from '../domain/enums.ts';
import { createI18n, type I18n } from '../i18n/index.ts';
import { transactionTitle } from '../i18n/transactions.ts';
import type { Locale } from '../i18n/locales.ts';
import {
  normalizeForSearch,
  type SearchPeriod,
  type TransactionHighlight,
} from '../services/BalanceInsightsService.ts';
import type { ChatRequest, IChatLlmClient } from './IChatLlmClient.ts';
import type { StatementToolbox } from './statementTools.ts';

const RECENT_ITEMS = 3;
const ALL_MATCHES = 20;

/** Words that point to each category (already without accents and lowercase), in Portuguese and English. */
const CATEGORY_KEYWORDS: [TransactionCategory, string[]][] = [
  ['FOOD', ['mercado', 'supermercado', 'comida', 'alimentacao', 'restaurante', 'lanche', 'padaria', 'ifood',
    'groceries', 'grocery', 'supermarket', 'food', 'restaurant', 'restaurants', 'bakery', 'lunch', 'dinner']],
  ['TRANSPORT', ['transporte', 'metro', 'onibus', 'taxi', 'combustivel', 'gasolina', 'corrida',
    'transport', 'transportation', 'subway', 'bus', 'fuel', 'ride', 'rides']],
  ['HOUSING', ['aluguel', 'moradia', 'condominio', 'rent', 'housing']],
  ['LEISURE', ['lazer', 'cinema', 'streaming', 'show', 'viagem', 'leisure', 'movies', 'entertainment', 'travel']],
  ['HEALTH', ['saude', 'farmacia', 'drogaria', 'medico', 'remedio', 'health', 'pharmacy', 'doctor', 'medicine']],
  ['SHOPPING', ['compras', 'loja', 'eletronico', 'roupa', 'fornecedor', 'fornecedores',
    'shopping', 'store', 'clothes', 'electronics', 'supplier', 'suppliers']],
  ['SERVICES', ['contas', 'servicos', 'luz', 'energia', 'internet', 'agua', 'bills', 'utilities', 'electricity', 'water']],
  ['EDUCATION', ['educacao', 'curso', 'escola', 'faculdade', 'education', 'course', 'school', 'college']],
  ['FEES', ['taxa', 'taxas', 'tarifa', 'mdr', 'fee', 'fees']],
  ['SALES', ['venda', 'vendas', 'faturei', 'faturamento', 'sale', 'sales', 'revenue']],
  ['INCOME', ['salario', 'renda', 'salary', 'income']],
  ['TRANSFERS', ['transferencia', 'transferencias', 'transfer', 'transfers']],
];
const DEBIT_WORDS = [
  'gastei', 'gasto', 'gastos', 'paguei', 'pago', 'saiu', 'saidas', 'saida', 'despesa', 'despesas', 'comprei',
  'spent', 'spend', 'spending', 'paid', 'pay', 'expense', 'expenses', 'bought', 'outflow', 'outflows',
];
const CREDIT_WORDS = [
  'recebi', 'recebido', 'entrou', 'entradas', 'entrada', 'ganhei', 'vendi', 'receita', 'receitas',
  'received', 'receive', 'earned', 'inflow', 'inflows', 'sold',
];
const INCOME_CATEGORIES: TransactionCategory[] = ['SALES', 'INCOME'];

/** Recognized intents (single words or phrases). */
const BALANCE_WORDS = ['saldo', 'balance'];
const BALANCE_PHRASES = ['quanto tenho', 'how much do i have', 'how much money do i have'];
const LARGEST_WORDS = ['maior', 'maiores', 'largest', 'biggest', 'highest'];
const LARGEST_PHRASES = ['mais caro', 'most expensive'];
const RECENT_WORDS = ['ultimo', 'ultimos', 'ultima', 'ultimas', 'recentes', 'last', 'latest', 'recent', 'recently'];
/**
 * "Últimos 30 dias", "last month" are about a PERIOD, not "latest entries". These phrases are
 * removed before looking for the intent (the period has already been read by `detectPeriod`).
 */
const PERIOD_EXPRESSION = /\b(ultim[oa]s?|last|past) (\d+ )?(dias?|days?|semanas?|weeks?|mes|meses|months?)\b/g;
const SUMMARY_WORDS = ['resumo', 'resuma', 'estou', 'summary', 'summarize', 'overview'];

/** The answer sentences in each language (amounts, dates and categories already arrive formatted). */
interface ChatTemplates {
  periods: Record<SearchPeriod, string>;
  balance: (amount: string) => string;
  counterparty: (name: string, direction?: TransactionDirection) => string;
  category: (label: string) => string;
  item: (amount: string, who: string, date: string) => string;
  entries: (count: number) => string;
  totalVerb: (direction?: TransactionDirection) => string;
  total: (when: string, verb: string, amount: string, target: string, entries: string) => string;
  largestOf: (item: string) => string;
  noMatches: (target: string, when: string) => string;
  largestKind: (direction: TransactionDirection) => string;
  largest: (kind: string, target: string, when: string, item: string) => string;
  noEntriesIn: (when: string) => string;
  noEntriesYet: string;
  recent: (target: string, items: string) => string;
  summary: (inflow: string, outflow: string, balance: string, topCategory?: { label: string; percent: number }) => string;
  help: string;
}

const TEMPLATES: Record<Locale, ChatTemplates> = {
  'pt-BR': {
    periods: { '7d': 'nos últimos 7 dias', '30d': 'nos últimos 30 dias', month: 'neste mês', all: 'em todo o histórico' },
    balance: (amount) => `Seu saldo agora é de ${amount}.`,
    counterparty: (name, direction) => `${direction === 'CREDIT' ? 'de' : 'com'} ${name}`,
    category: (label) => `com ${label}`,
    item: (amount, who, date) => `${amount} em ${who} (${date})`,
    entries: (count) => (count === 1 ? '1 lançamento' : `${count} lançamentos`),
    totalVerb: (direction) => (direction === 'CREDIT' ? 'você recebeu' : direction === 'DEBIT' ? 'você gastou' : 'movimentaram'),
    total: (when, verb, amount, target, entries) => `${when}, ${verb} ${amount} ${target} em ${entries}.`,
    largestOf: (item) => `O maior foi de ${item}.`,
    noMatches: (target, when) => `Não encontrei lançamentos ${target} ${when}. Tente outro período, como "em todo o histórico".`,
    largestKind: (direction) => (direction === 'CREDIT' ? 'A maior entrada' : 'O maior gasto'),
    largest: (kind, target, when, item) => `${kind} ${target} ${when} foi de ${item}.`,
    noEntriesIn: (when) => `Não encontrei lançamentos ${when}.`,
    noEntriesYet: 'Ainda não há lançamentos na sua conta.',
    recent: (target, items) => `Seus últimos lançamentos ${target}: ${items}.`,
    summary: (inflow, outflow, balance, top) =>
      `Nos últimos 30 dias entraram ${inflow} e saíram ${outflow}.` +
      (top ? ` A maior parte dos gastos foi com ${top.label} (${top.percent}%).` : '') +
      ` Seu saldo agora é de ${balance}.`,
    help:
      'Estou no modo demonstração e entendo perguntas simples sobre o seu extrato. ' +
      'Experimente: "quanto gastei com transporte este mês?", "qual foi meu maior gasto?", ' +
      '"quanto paguei ao Uber?" ou "quais foram meus últimos lançamentos?".',
  },
  en: {
    periods: { '7d': 'in the last 7 days', '30d': 'in the last 30 days', month: 'this month', all: 'across your whole history' },
    balance: (amount) => `Your balance is now ${amount}.`,
    counterparty: (name, direction) => `${direction === 'CREDIT' ? 'from' : 'on'} ${name}`,
    category: (label) => `on ${label}`,
    item: (amount, who, date) => `${amount} at ${who} (${date})`,
    entries: (count) => (count === 1 ? '1 entry' : `${count} entries`),
    totalVerb: (direction) => (direction === 'CREDIT' ? 'you received' : direction === 'DEBIT' ? 'you spent' : 'you moved'),
    total: (when, verb, amount, target, entries) => `${when}, ${verb} ${amount} ${target} across ${entries}.`,
    largestOf: (item) => `The largest was ${item}.`,
    noMatches: (target, when) => `I couldn't find any entries ${target} ${when}. Try another period, such as "all time".`,
    largestKind: (direction) => (direction === 'CREDIT' ? 'Your largest income' : 'Your largest expense'),
    largest: (kind, target, when, item) => `${kind} ${target} ${when} was ${item}.`,
    noEntriesIn: (when) => `I couldn't find any entries ${when}.`,
    noEntriesYet: 'There are no entries in your account yet.',
    recent: (target, items) => `Your latest entries ${target}: ${items}.`,
    summary: (inflow, outflow, balance, top) =>
      `In the last 30 days, ${inflow} came in and ${outflow} went out.` +
      (top ? ` Most of your spending went to ${top.label} (${top.percent}%).` : '') +
      ` Your balance is now ${balance}.`,
    help:
      "I'm in demo mode and understand simple questions about your statement. " +
      'Try: "how much did I spend on transport this month?", "what was my largest expense?", ' +
      '"how much did I pay Uber?" or "what were my latest transactions?".',
  },
};

/** The "taken apart" question: what the user wants to know and with which filters. */
interface ParsedQuestion {
  words: string[];
  /** Words used to find the intent (without the period expressions). */
  intentWords: string[];
  normalized: string;
  period: SearchPeriod;
  direction?: TransactionDirection;
  category?: TransactionCategory;
  counterparty?: string;
}

/** What each answer needs: data, the language's texts and formatters. */
interface AnswerContext {
  toolbox: StatementToolbox;
  text: ChatTemplates;
  i18n: I18n;
}

export class MockChatLlmClient implements IChatLlmClient {
  readonly source = 'mock';

  /** Answers with simple rules; always with numbers from the toolbox, in the requested language. */
  async reply({ question, toolbox, locale }: ChatRequest): Promise<string> {
    const context: AnswerContext = { toolbox, text: TEMPLATES[locale], i18n: createI18n(locale) };
    const parsed = parseQuestion(question, toolbox.counterparties());
    if (hasAny(parsed, BALANCE_WORDS) || hasPhrase(parsed, BALANCE_PHRASES)) return answerBalance(context);
    if (hasAny(parsed, LARGEST_WORDS) || hasPhrase(parsed, LARGEST_PHRASES)) return answerLargest(parsed, context);
    if (hasAny(parsed, RECENT_WORDS)) return answerRecent(parsed, context);
    if (parsed.category || parsed.counterparty || parsed.direction) return answerTotal(parsed, context);
    if (hasAny(parsed, SUMMARY_WORDS)) return answerSummary(context);
    return context.text.help;
  }
}

function parseQuestion(question: string, counterparties: string[]): ParsedQuestion {
  const normalized = normalizeForSearch(question);
  const words = toWords(normalized);
  const intentWords = toWords(normalized.replace(PERIOD_EXPRESSION, ' '));
  const counterparty = counterparties.find((name) => mentionsName(normalized, words, name));
  const category = counterparty ? undefined : CATEGORY_KEYWORDS.find(([, keys]) => keys.some((key) => words.includes(key)))?.[0];
  const direction: TransactionDirection | undefined = words.some((word) => CREDIT_WORDS.includes(word))
    ? 'CREDIT'
    : words.some((word) => DEBIT_WORDS.includes(word))
      ? 'DEBIT'
      : category && INCOME_CATEGORIES.includes(category)
        ? 'CREDIT'
        : category
          ? 'DEBIT'
          : undefined;
  return { words, intentWords, normalized, period: detectPeriod(normalized, words), direction, category, counterparty };
}

function toWords(normalized: string): string[] {
  return normalized.split(/[^a-z0-9]+/).filter(Boolean);
}

/** The full name appears in the question, or its first word appears on its own (e.g., "uber"). */
function mentionsName(normalized: string, words: string[], name: string): boolean {
  const normalizedName = normalizeForSearch(name);
  if (normalized.includes(normalizedName)) return true;
  const firstWord = normalizedName.split(/[^a-z0-9]+/)[0] ?? '';
  const isCategoryWord = CATEGORY_KEYWORDS.some(([, keys]) => keys.includes(firstWord));
  return firstWord.length >= 2 && !isCategoryWord && words.includes(firstWord);
}

function detectPeriod(normalized: string, words: string[]): SearchPeriod {
  if (words.includes('semana') || words.includes('week') || normalized.includes('7 dias') || normalized.includes('7 days')) {
    return '7d';
  }
  if (normalized.includes('30 dias') || normalized.includes('30 days')) return '30d';
  if (words.includes('mes') || words.includes('month')) return 'month';
  const allTime = ['tudo', 'sempre', 'ever'].some((word) => words.includes(word));
  if (allTime || normalized.includes('historico') || normalized.includes('history') || normalized.includes('all time')) {
    return 'all';
  }
  return '30d';
}

function hasAny(parsed: ParsedQuestion, keys: string[]): boolean {
  return keys.some((key) => parsed.intentWords.includes(key));
}

function hasPhrase(parsed: ParsedQuestion, phrases: string[]): boolean {
  return phrases.some((phrase) => parsed.normalized.includes(phrase));
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Joins the parts and removes double spaces (when there's no "target", a gap is left in the sentence). */
function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** "com transporte", "com Uber", "de Nuvem Tecnologia" / "on transport", "from Nuvem" — or nothing. */
function targetPhrase(parsed: ParsedQuestion, { text, i18n }: AnswerContext): string {
  if (parsed.counterparty) return text.counterparty(parsed.counterparty, parsed.direction);
  if (parsed.category) return text.category(i18n.t.labels.categories[parsed.category].toLowerCase());
  return '';
}

function describeItem(item: TransactionHighlight, { text, i18n }: AnswerContext): string {
  const who = transactionTitle(i18n.t, item);
  return text.item(i18n.fmt.money(item.amountCents), who, i18n.fmt.shortDate(item.createdAt));
}

function search(parsed: ParsedQuestion, toolbox: StatementToolbox, sort: 'recent' | 'largest', limit: number) {
  return toolbox.search({
    period: parsed.period,
    direction: parsed.direction,
    category: parsed.category,
    text: parsed.counterparty,
    sort,
    limit,
  });
}

function answerBalance({ toolbox, text, i18n }: AnswerContext): string {
  return text.balance(i18n.fmt.money(toolbox.balance().balanceCents));
}

function answerTotal(parsed: ParsedQuestion, context: AnswerContext): string {
  const { toolbox, text, i18n } = context;
  const result = search(parsed, toolbox, 'largest', ALL_MATCHES);
  const target = targetPhrase(parsed, context);
  const when = text.periods[parsed.period];
  if (result.count === 0) return tidy(text.noMatches(target, when));
  const total = tidy(
    text.total(capitalize(when), text.totalVerb(parsed.direction), i18n.fmt.money(result.totalCents), target, text.entries(result.count)),
  );
  const [top] = result.items;
  return top && result.count > 1 ? `${total} ${text.largestOf(describeItem(top, context))}` : total;
}

function answerLargest(parsed: ParsedQuestion, context: AnswerContext): string {
  const { toolbox, text } = context;
  const direction = parsed.direction ?? 'DEBIT';
  const withDirection = { ...parsed, direction };
  const [top] = search(withDirection, toolbox, 'largest', 1).items;
  const when = text.periods[parsed.period];
  if (!top) return text.noEntriesIn(when);
  return tidy(text.largest(text.largestKind(direction), targetPhrase(withDirection, context), when, describeItem(top, context)));
}

function answerRecent(parsed: ParsedQuestion, context: AnswerContext): string {
  const { toolbox, text } = context;
  const result = search({ ...parsed, period: 'all' }, toolbox, 'recent', RECENT_ITEMS);
  if (result.items.length === 0) return text.noEntriesYet;
  const items = result.items.map((item) => describeItem(item, context)).join('; ');
  return tidy(text.recent(targetPhrase(parsed, context), items));
}

function answerSummary({ toolbox, text, i18n }: AnswerContext): string {
  const data = toolbox.periodSummary('30d');
  const [top] = data.topSpendingCategories;
  const topCategory = top
    ? { label: i18n.t.labels.categories[top.category].toLowerCase(), percent: top.sharePercent }
    : undefined;
  return text.summary(i18n.fmt.money(data.inflowCents), i18n.fmt.money(data.outflowCents), i18n.fmt.money(data.balanceCents), topCategory);
}
