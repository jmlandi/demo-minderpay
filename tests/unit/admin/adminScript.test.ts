/**
 * What it is: tests of public/js/admin.js, run against a tiny fake page.
 * Why it exists: the busy buttons, the confirm questions and the messages that hide live only in the browser, so
 *   without this a double submit or a delete with no question would pass every server test.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SCRIPT = readFileSync(join(process.cwd(), 'public', 'js', 'admin.js'), 'utf8');

type Listener = (event: unknown) => void;

/** Just enough of a DOM element for admin.js. */
class FakeElement {
  hidden = false;
  disabled = false;
  textContent = '';
  dataset: Record<string, string> = {};
  private readonly listeners = new Map<string, Listener>();

  constructor(
    private readonly attributes: Record<string, string> = {},
    private readonly children: Record<string, FakeElement> = {},
  ) {}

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
    return this.children[selector] ?? null;
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, listener);
  }
  fire(type: string): void {
    this.listeners.get(type)?.({});
  }
}

/** Runs the script on a page with these message banners. */
function load(banners: FakeElement[] = [], answer = true) {
  const documentListeners = new Map<string, Listener>();
  const windowListeners = new Map<string, Listener>();
  const timers: Array<{ run: () => void; ms: number }> = [];
  const confirm = vi.fn(() => answer);
  runInNewContext(SCRIPT, {
    document: {
      querySelectorAll: (selector: string) => (selector === '[data-banner]' ? banners : []),
      addEventListener: (type: string, listener: Listener) => documentListeners.set(type, listener),
    },
    window: {
      confirm,
      setTimeout: (run: () => void, ms: number) => timers.push({ run, ms }),
      addEventListener: (type: string, listener: Listener) => windowListeners.set(type, listener),
    },
  });
  const submit = (form: FakeElement, submitter: FakeElement | null) => {
    const preventDefault = vi.fn();
    documentListeners.get('submit')?.({ target: form, submitter, preventDefault, defaultPrevented: false });
    return preventDefault;
  };
  const pageShow = (persisted: boolean) => windowListeners.get('pageshow')?.({ persisted });
  return { submit, pageShow, confirm, timers };
}

function saveButton(): FakeElement {
  const button = new FakeElement({ 'data-busy-label': 'Saving…' });
  button.textContent = 'Save keys';
  return button;
}

describe('admin.js: busy forms', () => {
  it('a submit disables the button, marks it busy and shows the busy text', () => {
    const page = load();
    const button = saveButton();
    const prevented = page.submit(new FakeElement(), button);
    expect(prevented).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Saving…');
  });

  it('a second submit of the same form is stopped', () => {
    const page = load();
    const form = new FakeElement();
    page.submit(form, saveButton());
    expect(page.submit(form, saveButton())).toHaveBeenCalled();
  });

  it('coming back with the Back button gives the button back', () => {
    const page = load();
    const form = new FakeElement();
    const button = saveButton();
    page.submit(form, button);
    page.pageShow(true);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBeNull();
    expect(button.textContent).toBe('Save keys');
    expect(page.submit(form, button)).not.toHaveBeenCalled();
  });
});

describe('admin.js: confirm questions', () => {
  it('asks with the text of data-confirm, and does nothing when the answer is no', () => {
    const page = load([], false);
    const button = saveButton();
    const prevented = page.submit(new FakeElement({ 'data-confirm': 'Delete all keys?' }), button);
    expect(page.confirm).toHaveBeenCalledWith('Delete all keys?');
    expect(prevented).toHaveBeenCalled();
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Save keys');
  });

  it('goes on when the answer is yes', () => {
    const page = load([], true);
    const button = saveButton();
    expect(page.submit(new FakeElement({ 'data-confirm': 'Sure?' }), button)).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
  });

  it('does not ask on a form without data-confirm', () => {
    const page = load();
    page.submit(new FakeElement(), saveButton());
    expect(page.confirm).not.toHaveBeenCalled();
  });
});

describe('admin.js: messages', () => {
  function banner(kind: 'ok' | 'error') {
    const close = new FakeElement();
    close.hidden = true;
    return { element: new FakeElement({ 'data-banner': kind }, { '[data-banner-close]': close }), close };
  }

  it('shows the close button, and a click on it hides the message', () => {
    const error = banner('error');
    load([error.element]);
    expect(error.close.hidden).toBe(false);
    error.close.fire('click');
    expect(error.element.hidden).toBe(true);
  });

  it('hides an ok message after 6 seconds, and leaves an error on screen', () => {
    const ok = banner('ok');
    const error = banner('error');
    const page = load([ok.element, error.element]);
    expect(page.timers.map((timer) => timer.ms)).toEqual([6000]);
    page.timers[0]?.run();
    expect(ok.element.hidden).toBe(true);
    expect(error.element.hidden).toBe(false);
  });
});
