/**
 * What it is: integration tests of the "My keys" screen (email key CRUD through the interface)
 *   and of the "Test accounts" shortcut in Pix step 1.
 */
import { describe, expect, it } from 'vitest';
import { OTHER_VALID_CPF, personInput, VALID_CNPJ } from '../fixtures.ts';
import { createTestApp } from './testApp.ts';

function createBrowser(app: ReturnType<typeof createTestApp>['app']) {
  let cookie = '';
  async function send(method: 'GET' | 'POST', path: string, form?: Record<string, string>) {
    const headers: Record<string, string> = cookie ? { cookie, host: 'localhost:3000' } : { host: 'localhost:3000' };
    if (form) headers['content-type'] = 'application/x-www-form-urlencoded';
    const response = await app.request(path, { method, headers, body: form ? new URLSearchParams(form) : undefined });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0] ?? '';
    return { status: response.status, location: response.headers.get('location'), html: await response.text() };
  }
  return { get: (path: string) => send('GET', path), post: (path: string, form: Record<string, string> = {}) => send('POST', path, form) };
}

async function setup() {
  const testApp = createTestApp();
  const { services } = testApp.container;
  const person = services.customers.create(personInput({ name: 'Marina Duarte', document: OTHER_VALID_CPF }));
  const personAccount = services.accounts.open(person.id);
  const merchant = services.customers.create(personInput({ type: 'PJ', name: 'Café Bom Grão', document: VALID_CNPJ }));
  const merchantAccount = services.accounts.open(merchant.id);
  const browser = createBrowser(testApp.app);
  await browser.post('/entrar', { customerId: person.id });
  return { ...testApp, browser, personAccount, merchantAccount };
}

/** Gets the key id from the delete form's action. */
function keyIdFrom(html: string): string {
  const id = /action="\/pix\/chaves\/([^/]+)\/excluir"/.exec(html)?.[1];
  if (!id) throw new Error('chave não encontrada na página');
  return id;
}

describe('"My keys" screen', () => {
  it('creates, lists, replaces and deletes an email key', async () => {
    const { browser } = await setup();
    expect((await browser.get('/pix/chaves')).html).toContain('Nenhuma chave cadastrada');

    const created = await browser.post('/pix/chaves', { email: 'Marina@Example.com' });
    expect(created).toMatchObject({ status: 302, location: '/pix/chaves?ok=criada' });
    const list = await browser.get('/pix/chaves?ok=criada');
    expect(list.html).toContain('marina@example.com');
    expect(list.html).toContain('Chave cadastrada');

    const id = keyIdFrom(list.html);
    expect((await browser.post(`/pix/chaves/${id}/trocar`, { email: 'marina.nova@example.com' })).location).toBe(
      '/pix/chaves?ok=trocada',
    );
    const afterReplace = await browser.get('/pix/chaves');
    expect(afterReplace.html).toContain('marina.nova@example.com');
    expect(afterReplace.html).not.toContain('>marina@example.com<');

    expect((await browser.post(`/pix/chaves/${keyIdFrom(afterReplace.html)}/excluir`)).location).toBe('/pix/chaves?ok=excluida');
    expect((await browser.get('/pix/chaves')).html).toContain('Nenhuma chave cadastrada');
  });

  it('invalid or already used email goes back to the field with the message', async () => {
    const { browser, container, merchantAccount } = await setup();
    const invalid = await browser.post('/pix/chaves', { email: 'sem-arroba' });
    expect(invalid.status).toBe(400);
    expect(invalid.html).toContain('Chave Pix de e-mail inválida');
    expect(invalid.html).toContain('value="sem-arroba"');

    container.services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });
    const duplicated = await browser.post('/pix/chaves', { email: 'loja@example.com' });
    expect(duplicated.status).toBe(409);
    expect(duplicated.html).toContain('já está cadastrada');
  });

  it('replace is atomic: if the new email already exists, the old key stays', async () => {
    const { browser, container, merchantAccount } = await setup();
    container.services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });
    await browser.post('/pix/chaves', { email: 'marina@example.com' });
    const id = keyIdFrom((await browser.get('/pix/chaves')).html);

    const response = await browser.post(`/pix/chaves/${id}/trocar`, { email: 'loja@example.com' });
    expect(response.status).toBe(409);
    expect(response.html).toContain('Não foi possível trocar a chave');
    expect((await browser.get('/pix/chaves')).html).toContain('marina@example.com');
  });

  it("a key from another account, or one that isn't an email, responds 404 on screen", async () => {
    const { browser, container, merchantAccount, personAccount } = await setup();
    const otherAccountKey = container.services.pixKeys.register(merchantAccount.id, {
      keyType: 'EMAIL',
      keyValue: 'loja@example.com',
    });
    expect((await browser.post(`/pix/chaves/${otherAccountKey.id}/excluir`)).status).toBe(404);

    const cpfKey = container.services.pixKeys.register(personAccount.id, { keyType: 'CPF', keyValue: OTHER_VALID_CPF });
    expect((await browser.post(`/pix/chaves/${cpfKey.id}/excluir`)).status).toBe(404);
    expect((await browser.get('/pix/chaves')).html).toContain('Somente leitura');
  });
});

describe('"Test accounts" shortcut in Pix', () => {
  it("shows the other accounts' email keys and goes straight to the amount step", async () => {
    const { browser, container, merchantAccount } = await setup();
    container.services.pixKeys.register(merchantAccount.id, { keyType: 'EMAIL', keyValue: 'loja@example.com' });
    const step1 = await browser.get('/pix');
    expect(step1.html).toContain('Contas de teste');
    expect(step1.html).toContain('href="/pix/valor?chave=loja%40example.com"');

    const step2 = await browser.get('/pix/valor?chave=loja%40example.com');
    expect(step2.html).toContain('Café Bom Grão');
    expect(step2.html).toContain('Minders Pay');
  });
});
