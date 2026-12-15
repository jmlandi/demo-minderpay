/**
 * What it is: tests of public/js/agent.js, run against a tiny fake page.
 * Why it exists: the waiting bubble, the locked buttons and the "still working" text live only in the browser, so
 *   without this a double submit or a bubble that never appears would pass every server test.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SCRIPT = readFileSync(join(process.cwd(), 'public', 'js', 'agent.js'), 'utf8');

type Listener = (event: Record<string, unknown>) => void;

/** Just enough of a DOM element for agent.js. */
class FakeElement {
  hidden = false;
  disabled = false;
  textContent = '';
  value = '';
  readonly classes = new Set<string>();
  readonly classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
  };
  readonly scrollIntoView = vi.fn();
  readonly listeners: Array<{ type: string; listener: Listener; capture: boolean }> = [];
  readonly children: Record<string, FakeElement[]> = {};

  constructor(readonly attributes: Record<string, string> = {}) {}

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  removeAttribute(name: string): void {
    delete this.attributes[name];
  }
  querySelector(selector: string): FakeElement | null {
    return this.children[selector]?.[0] ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.children[selector] ?? [];
  }
  addEventListener(type: string, listener: Listener, capture = false): void {
    this.listeners.push({ type, listener, capture });
  }
  click(): { preventDefault: ReturnType<typeof vi.fn>; stopPropagation: ReturnType<typeof vi.fn> } {
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    for (const item of this.listeners.filter((entry) => entry.type === 'click')) item.listener(event);
    return event;
  }
}

function button(label: string, busyLabel = 'Pensando…'): FakeElement {
  const element = new FakeElement({ 'data-busy-label': busyLabel });
  element.textContent = label;
  return element;
}

/** A chat page: a typed question, two suggestions, a locked link and button, and the hidden bubbles. */
function chatPage({ emptyChat = false } = {}) {
  const askButton = button('Perguntar');
  const textarea = new FakeElement({ name: 'question' });
  const askForm = new FakeElement({ 'data-agent-form': '' });
  askForm.children['[name="question"]'] = [textarea];
  askForm.children['button'] = [askButton];

  const suggestionButton = button('Quanto paguei ao Uber?');
  const suggestionInput = new FakeElement({ name: 'question' });
  suggestionInput.value = 'Quanto paguei ao Uber?';
  const suggestionForm = new FakeElement({ 'data-agent-form': '' });
  suggestionForm.children['[name="question"]'] = [suggestionInput];
  suggestionForm.children['button'] = [suggestionButton];

  const chip = new FakeElement({ href: '/summary?period=7d' });
  const newConversation = new FakeElement();
  const intro = new FakeElement();
  const answer = new FakeElement();
  const list = new FakeElement();
  list.hidden = emptyChat;
  const userBubble = new FakeElement();
  userBubble.hidden = true;
  const question = new FakeElement();
  const status = new FakeElement();
  status.textContent = 'O agente está lendo seu extrato…';
  const pending = new FakeElement({ 'data-slow-text': 'Ainda calculando, quase lá…' });
  pending.hidden = true;
  pending.children['[data-agent-status]'] = [status];

  const byDocumentSelector: Record<string, FakeElement[]> = {
    '[data-agent-lock]': [chip, newConversation],
    '[data-agent-question]': [question],
    '[data-agent-intro], [data-agent-answer]': [intro, answer],
    '[data-agent-list], [data-agent-user], [data-agent-pending]': [list, userBubble, pending],
    '[data-agent-pending]': [pending],
    '[data-agent-form]': [askForm, suggestionForm],
  };
  const documentListeners = new Map<string, Listener>();
  const windowListeners = new Map<string, Listener>();
  const timers: Array<{ run: () => void; ms: number }> = [];
  const clearTimeout = vi.fn();
  runInNewContext(SCRIPT, {
    document: {
      querySelectorAll: (selector: string) => byDocumentSelector[selector] ?? [],
      querySelector: (selector: string) => byDocumentSelector[selector]?.[0] ?? null,
      addEventListener: (type: string, listener: Listener) => documentListeners.set(type, listener),
    },
    window: {
      setTimeout: (run: () => void, ms: number) => timers.push({ run, ms }),
      clearTimeout,
      addEventListener: (type: string, listener: Listener) => windowListeners.set(type, listener),
    },
  });

  const submit = (form: FakeElement, submitter: FakeElement | null = null) => {
    const preventDefault = vi.fn();
    documentListeners.get('submit')?.({ target: form, submitter, preventDefault });
    return preventDefault;
  };
  const pageShow = (persisted: boolean) => windowListeners.get('pageshow')?.({ persisted });
  return {
    askForm, askButton, textarea, suggestionForm, suggestionButton, chip, newConversation,
    intro, answer, list, userBubble, question, status, pending, timers, clearTimeout, submit, pageShow,
  };
}

describe('agent.js: waiting state', () => {
  it('shows the question and the pending bubble, and hides the intro', () => {
    const page = chatPage({ emptyChat: true });
    page.textarea.value = '  Quanto gastei com mercado?  ';

    const prevented = page.submit(page.askForm, page.askButton);

    expect(prevented).not.toHaveBeenCalled(); // the form is still sent to the server
    expect(page.question.textContent).toBe('Quanto gastei com mercado?');
    expect(page.list.hidden).toBe(false);
    expect(page.userBubble.hidden).toBe(false);
    expect(page.pending.hidden).toBe(false);
    expect(page.intro.hidden).toBe(true);
    expect(page.answer.hidden).toBe(true);
    expect(page.pending.scrollIntoView).toHaveBeenCalled();
  });

  it('takes the question of a suggestion from its hidden field', () => {
    const page = chatPage();
    page.submit(page.suggestionForm, page.suggestionButton);
    expect(page.question.textContent).toBe('Quanto paguei ao Uber?');
  });

  it('turns off every agent button, and the pressed one says what is going on', () => {
    const page = chatPage();
    page.submit(page.askForm, page.askButton);

    expect(page.askButton.disabled).toBe(true);
    expect(page.suggestionButton.disabled).toBe(true);
    expect(page.askButton.textContent).toBe('Pensando…');
    expect(page.askButton.getAttribute('aria-busy')).toBe('true');
    expect(page.suggestionButton.textContent).toBe('Quanto paguei ao Uber?');
    expect(page.suggestionButton.getAttribute('aria-busy')).toBeNull();
  });

  it('falls back to the first button of the form when the browser gives no submitter', () => {
    const page = chatPage();
    page.submit(page.askForm, null);
    expect(page.askButton.textContent).toBe('Pensando…');
  });

  it('locks the links and the new conversation button', () => {
    const page = chatPage();
    page.submit(page.askForm, page.askButton);

    for (const locked of [page.chip, page.newConversation]) {
      expect(locked.getAttribute('aria-disabled')).toBe('true');
      expect(locked.classes.has('is-locked')).toBe(true);
    }
  });

  it('refuses a second submit while the first is on', () => {
    const page = chatPage();
    page.submit(page.askForm, page.askButton);

    expect(page.submit(page.suggestionForm, page.suggestionButton)).toHaveBeenCalledTimes(1);
  });

  it('ignores a form that is not an agent form', () => {
    const page = chatPage();
    const other = new FakeElement();
    expect(page.submit(other)).not.toHaveBeenCalled();
    expect(page.askButton.disabled).toBe(false);
  });

  it('stops a click on a locked link only while the agent works, before track.js sees it', () => {
    const page = chatPage();
    expect(page.chip.click().preventDefault).not.toHaveBeenCalled();

    page.submit(page.askForm, page.askButton);
    const blocked = page.chip.click();
    expect(blocked.preventDefault).toHaveBeenCalled();
    expect(blocked.stopPropagation).toHaveBeenCalled();
    expect(page.chip.listeners[0]?.capture).toBe(true);
  });

  it('says it is still working after 8 seconds', () => {
    const page = chatPage();
    page.submit(page.askForm, page.askButton);

    expect(page.timers).toHaveLength(1);
    expect(page.timers[0]?.ms).toBe(8000);
    expect(page.status.textContent).toBe('O agente está lendo seu extrato…');
    page.timers[0]?.run();
    expect(page.status.textContent).toBe('Ainda calculando, quase lá…');
  });

  it('puts everything back when the browser brings the page back from memory', () => {
    const page = chatPage({ emptyChat: true });
    page.textarea.value = 'oi';
    page.submit(page.askForm, page.askButton);
    page.timers[0]?.run();

    page.pageShow(true);

    expect(page.askButton.disabled).toBe(false);
    expect(page.askButton.textContent).toBe('Perguntar');
    expect(page.askButton.getAttribute('aria-busy')).toBeNull();
    expect(page.suggestionButton.disabled).toBe(false);
    expect(page.chip.getAttribute('aria-disabled')).toBeNull();
    expect(page.chip.classes.has('is-locked')).toBe(false);
    expect(page.list.hidden).toBe(true);
    expect(page.userBubble.hidden).toBe(true);
    expect(page.pending.hidden).toBe(true);
    expect(page.intro.hidden).toBe(false);
    expect(page.question.textContent).toBe('');
    expect(page.status.textContent).toBe('O agente está lendo seu extrato…');
    expect(page.clearTimeout).toHaveBeenCalled();
    expect(page.submit(page.askForm, page.askButton)).not.toHaveBeenCalled(); // free to ask again
  });

  it('does nothing on a normal pageshow', () => {
    const page = chatPage();
    page.submit(page.askForm, page.askButton);
    page.pageShow(false);
    expect(page.askButton.disabled).toBe(true);
  });
});

describe('agent.js: static rules', () => {
  it('builds no HTML: no innerHTML, outerHTML or insertAdjacentHTML', () => {
    expect(SCRIPT).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });
});
