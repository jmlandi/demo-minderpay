/**
 * What it is: the admin screens (Visão geral, Ao vivo, Chaves, Banco, Guia) and their shared frame.
 * Why it exists: the analyst who does not code sees the status of their own demo, each event as it flows, and how to
 *   test the three tools, without a terminal. Secrets are never written back into the HTML: the password inputs are
 *   always empty and only a mask is shown.
 * Used by: admin/adminRoutes.tsx.
 */
import { raw } from 'hono/html';
import type { Child, FC } from 'hono/jsx';
import type { AdminKeysView, AdminOverview } from './AdminService.ts';
import {
  DESTINATION_ROUTES,
  TRACKING_PLAN,
  type DestinationName,
  type EventCategory,
} from '../analytics/trackingPlan.ts';
import type { AnalyticsEvent } from '../analytics/IAnalyticsTracker.ts';
import type { VendorStatus } from '../workspaces/WorkspaceAnalytics.ts';
import { EVENT_LABEL_PT } from './eventLabels.ts';

export type AdminTab = 'visao' | 'ao-vivo' | 'chaves' | 'banco' | 'guia';

const TABS: Array<{ id: AdminTab; label: string; href: string }> = [
  { id: 'visao', label: 'Visão geral', href: '/admin' },
  { id: 'ao-vivo', label: 'Ao vivo', href: '/admin/ao-vivo' },
  { id: 'chaves', label: 'Chaves', href: '/admin/chaves' },
  { id: 'banco', label: 'Banco', href: '/admin/banco' },
  { id: 'guia', label: 'Guia', href: '/admin/guia' },
];

const STATUS_LABEL: Record<VendorStatus, string> = {
  sem_chave: 'Sem chave',
  simulacao: 'Simulação',
  ativo: 'Ativo',
};

const TIME_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** Shared frame: head, the stylesheets, the sidebar (wide screens) or the top tabs (phones), and the signed-in email. */
export const AdminLayout: FC<{ tab: AdminTab; email: string; message?: string; error?: string; children?: Child }> = ({
  tab,
  email,
  message,
  error,
  children,
}) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="pt-BR">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>Painel | Minders Pay</title>
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Space+Mono:wght@400;700&display=swap" />
        <link rel="stylesheet" href="/static/styles/tokens.css" />
        <link rel="stylesheet" href="/static/styles/base.css" />
        <link rel="stylesheet" href="/static/styles/components.css" />
        <link rel="stylesheet" href="/static/styles/admin.css" />
      </head>
      <body class="m-admin">
        <div class="m-admin__shell">
          <aside class="m-admin__sidebar">
            <p class="m-admin__brand">Minders Pay</p>
            <nav class="m-admin__nav" aria-label="Painel">
              {TABS.map((item) => (
                <a
                  href={item.href}
                  class={item.id === tab ? 'm-admin__tab m-admin__tab--active' : 'm-admin__tab'}
                  aria-current={item.id === tab ? 'page' : undefined}
                >
                  {item.label}
                </a>
              ))}
              <a class="m-admin__tab" href="/">
                Abrir demo
              </a>
              <form method="post" action="/auth/logout">
                <button type="submit" class="m-admin__tab m-admin__tab--button">
                  Sair da conta
                </button>
              </form>
            </nav>
          </aside>
          <main class="m-admin__main">
            <header class="m-admin__header">
              <p class="m-admin__who">{email}</p>
            </header>
            {message ? <p class="m-admin__notice m-admin__notice--ok">{message}</p> : null}
            {error ? <p class="m-admin__notice m-admin__notice--error">{error}</p> : null}
            {children}
          </main>
        </div>
      </body>
    </html>
  </>
);

const Pill: FC<{ status: VendorStatus }> = ({ status }) => (
  <span class={`m-admin__pill m-admin__pill--${status}`}>{STATUS_LABEL[status]}</span>
);

/** "Visão geral": one card per vendor, the send mode, the daily AI cap and the last use. */
export const OverviewPage: FC<{ overview: AdminOverview; dailyLimit: number }> = ({ overview, dailyLimit }) => (
  <section class="m-admin__grid" aria-label="Situação">
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">Amplitude</h2>
      <Pill status={overview.status.amplitude} />
    </article>
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">Braze</h2>
      <Pill status={overview.status.braze} />
    </article>
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">AirBridge</h2>
      <Pill status={overview.status.airbridge} />
    </article>
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">Envio</h2>
      <p class="m-admin__value">{overview.sendForReal ? 'Enviar de verdade' : 'Só simulação'}</p>
    </article>
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">Limite de IA por dia</h2>
      <p class="m-admin__value">{dailyLimit} chamadas</p>
    </article>
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">Último uso</h2>
      <p class="m-admin__value">
        {overview.lastUsedMs === null ? 'Banco ainda não criado' : TIME_FORMAT.format(new Date(overview.lastUsedMs))}
      </p>
    </article>
    <article class="m-admin__card">
      <h2 class="m-admin__card-title">Eventos recentes</h2>
      <p class="m-admin__value">{overview.recentEvents}</p>
    </article>
  </section>
);

/** "Ao vivo": each event of the workspace as it happens. live.js keeps the list up to date from the stream. */
export const LivePage: FC = () => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Eventos ao vivo</h2>
      <p class="m-admin__text">
        Abra a demo em outra aba e faça uma ação, por exemplo um Pix. Cada evento aparece aqui em até 1 segundo.
      </p>
      <p class="m-admin__text">
        <strong>Simulação:</strong> o evento é montado e mostrado, mas nada sai do servidor. <strong>Enviado:</strong> foi
        mandado de verdade ao fornecedor (só com a chave salva e "Enviar de verdade" marcado).
      </p>
      <div class="m-admin__live-toolbar">
        <label class="m-admin__field">
          <span>Buscar pelo nome</span>
          <input type="search" id="live-filter-name" autocomplete="off" spellcheck={false} />
        </label>
        <label class="m-admin__field">
          <span>Mostrar</span>
          <select id="live-filter-kind">
            <option value="todos">Tudo</option>
            <option value="event">Eventos</option>
            <option value="ai_turn">Respostas da IA</option>
            <option value="rejected">Recusados</option>
          </select>
        </label>
        <button type="button" class="m-button m-button--ghost m-admin__live-pause" id="live-pause" aria-pressed="false">
          Pausar
        </button>
      </div>
      <p class="m-admin__hint" id="live-status" role="status" aria-live="polite">
        Conectando…
      </p>
      <ol class="m-admin__live-list" id="live-list" aria-label="Eventos"></ol>
    </section>
    <script src="/static/js/live.js" defer></script>
  </>
);

const CATEGORY_LABEL: Record<EventCategory, string> = {
  screen: 'Tela',
  interaction: 'Clique',
  account: 'Conta',
  transfer: 'Transferência',
  transaction: 'Transação',
  card: 'Cartão',
  agent: 'Agente',
};

const VENDOR_LABEL: Record<DestinationName, string> = {
  amplitude: 'Amplitude',
  braze: 'Braze',
  airbridge: 'AirBridge',
};

const DESTINATIONS = Object.keys(DESTINATION_ROUTES) as DestinationName[];

/** "Guia": how to test the three tools with the demo, and which events reach each one (from the tracking plan). */
export const GuidePage: FC = () => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Como testar com a demo</h2>
      <ol class="m-admin__steps">
        <li>Em Chaves, salve as chaves que você tem. Sem chave, tudo fica em simulação.</li>
        <li>Deixe "Enviar de verdade" desmarcado para só ver o que seria enviado, ou marque para enviar de verdade.</li>
        <li>Abra a demo em outra aba (Abrir demo) e faça uma ação, como um Pix.</li>
        <li>Volte a Ao vivo: o evento aparece com o nome, os destinos e o modo de cada um.</li>
      </ol>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Os destinos</h2>
      <dl class="m-admin__defs">
        <dt>Amplitude</dt>
        <dd>Recebe todos os eventos: telas, cliques, conta, transferências, transações, cartões e agentes.</dd>
        <dt>Braze</dt>
        <dd>Recebe só o que a pessoa fez com a conta: conta, transferências, transações, cartões e agentes.</dd>
        <dt>AirBridge</dt>
        <dd>Mesmo grupo do Braze: só o que a pessoa fez com a conta.</dd>
        <dt>Amplitude AI</dt>
        <dd>
          Recebe as respostas dos agentes (resumo do saldo e chat do extrato), como linhas "Respostas da IA". Guarda só
          ids, números, a origem da resposta e os nomes de modelo e ferramenta, nunca o texto da pergunta ou da resposta.
        </dd>
      </dl>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Eventos rastreados</h2>
      <p class="m-admin__text">✓ = o evento vai para esse destino. — = não vai.</p>
      <div class="m-admin__table-wrap">
        <table class="m-admin__table">
          <thead>
            <tr>
              <th scope="col">Evento</th>
              <th scope="col">Grupo</th>
              <th scope="col">O que é</th>
              {DESTINATIONS.map((name) => (
                <th scope="col">{VENDOR_LABEL[name]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(TRACKING_PLAN) as AnalyticsEvent[]).map((name) => {
              const plan = TRACKING_PLAN[name];
              return (
                <tr>
                  <th scope="row">
                    <code>{name}</code>
                  </th>
                  <td>{CATEGORY_LABEL[plan.category]}</td>
                  <td>{EVENT_LABEL_PT[name]}</td>
                  {DESTINATIONS.map((destination) => (
                    <td>{DESTINATION_ROUTES[destination].includes(plan.category) ? '✓' : '—'}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  </>
);

/** The secret field: empty input, and a hint with the mask of the current key (never the key itself). */
const SecretField: FC<{ name: string; label: string; mask: string }> = ({ name, label, mask }) => (
  <label class="m-admin__field">
    <span>{label}</span>
    <input type="password" name={name} value="" autocomplete="off" spellcheck={false} />
    <small class="m-admin__hint">{mask ? `Atual: ${mask}` : 'Nenhuma chave salva'}</small>
  </label>
);

/** "Chaves": the four vendor secrets (masked), the plain settings, the send toggle, and clear-all. */
export const KeysPage: FC<{ keys: AdminKeysView }> = ({ keys }) => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Suas chaves</h2>
      <p class="m-admin__text">
        As chaves ficam só na memória do servidor: somem ao sair da conta, ao reiniciar o servidor ou quando o banco é apagado.
        Campo vazio mantém a chave atual.
      </p>
      <form method="post" action="/admin/chaves" class="m-admin__form">
        <SecretField name="amplitudeApiKey" label="Amplitude: chave do projeto" mask={keys.masked.amplitudeApiKey} />
        <SecretField name="amplitudeAiApiKey" label="Amplitude AI: chave" mask={keys.masked.amplitudeAiApiKey} />
        <label class="m-admin__field">
          <span>Amplitude: região</span>
          <select name="amplitudeServerZone">
            <option value="US" selected={keys.amplitudeServerZone === 'US'}>
              US
            </option>
            <option value="EU" selected={keys.amplitudeServerZone === 'EU'}>
              EU
            </option>
          </select>
        </label>
        <SecretField name="brazeApiKey" label="Braze: chave REST" mask={keys.masked.brazeApiKey} />
        <label class="m-admin__field">
          <span>Braze: endereço REST</span>
          <input type="text" name="brazeEndpoint" value={keys.brazeEndpoint} autocomplete="off" />
          <small class="m-admin__hint">Só rest.&lt;região&gt;.braze.com ou .braze.eu</small>
        </label>
        <SecretField name="airbridgeApiToken" label="AirBridge: token" mask={keys.masked.airbridgeApiToken} />
        <label class="m-admin__field">
          <span>AirBridge: nome do app</span>
          <input type="text" name="airbridgeAppName" value={keys.airbridgeAppName} autocomplete="off" />
        </label>
        <label class="m-admin__field">
          <span>AirBridge: pacote</span>
          <input type="text" name="airbridgePackageName" value={keys.airbridgePackageName} autocomplete="off" />
        </label>
        <label class="m-admin__check">
          <input type="checkbox" name="enviarDeVerdade" value="on" checked={keys.sendForReal} />
          <span>Enviar de verdade (desmarcado = só simulação)</span>
        </label>
        <button class="m-button m-button--primary" type="submit">
          Salvar chaves
        </button>
      </form>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Status</h2>
      <p class="m-admin__text">
        Amplitude <Pill status={keys.status.amplitude} /> Braze <Pill status={keys.status.braze} /> AirBridge{' '}
        <Pill status={keys.status.airbridge} />
      </p>
      <form method="post" action="/admin/chaves/apagar">
        <button class="m-button m-button--ghost" type="submit">
          Apagar todas as chaves
        </button>
      </form>
    </section>
  </>
);

/** "Banco": reset the demo data, delete the database (with confirmation), clean idle databases now. */
export const DatabasePage: FC<{ lastUsedMs: number | null }> = ({ lastUsedMs }) => (
  <>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Seu banco de demonstração</h2>
      <p class="m-admin__text">
        {lastUsedMs === null
          ? 'Seu banco ainda não foi criado. Ele é criado quando você abre a demo.'
          : `Último uso: ${TIME_FORMAT.format(new Date(lastUsedMs))}.`}
      </p>
      <form method="post" action="/admin/banco/reset">
        <button class="m-button m-button--ghost" type="submit">
          Recriar com dados de demonstração
        </button>
      </form>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Apagar meu banco</h2>
      <p class="m-admin__text">Apaga seus dados e as chaves. A próxima visita cria a demo de novo.</p>
      <form method="post" action="/admin/banco/apagar" class="m-admin__form">
        <label class="m-admin__check">
          <input type="checkbox" name="confirmar" value="sim" />
          <span>Quero apagar meu banco</span>
        </label>
        <button class="m-button m-button--danger" type="submit">
          Apagar meu banco
        </button>
      </form>
    </section>
    <section class="m-admin__panel">
      <h2 class="m-admin__panel-title">Limpar bancos parados</h2>
      <p class="m-admin__text">Remove os bancos sem uso há mais de 3 dias (ou 1 dia, quando há mais de 5 bancos). É a mesma regra da limpeza automática.</p>
      <form method="post" action="/admin/banco/limpar">
        <button class="m-button m-button--ghost" type="submit">
          Limpar bancos parados agora
        </button>
      </form>
    </section>
  </>
);
