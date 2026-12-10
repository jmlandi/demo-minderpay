/**
 * What it is: tests of the scrubber that takes counterparty names and descriptions out of agent telemetry text.
 * Why it exists: those are other people's data; the screen may show them, Amplitude must not get them.
 */
import { describe, expect, it } from 'vitest';
import { createCounterpartyLabeler } from '../../../src/agents/counterpartyLabels.ts';
import { createTelemetryScrubber } from '../../../src/agents/telemetryText.ts';

const TEXTS = {
  names: ['Lucas Prado', 'João da Silva', 'Uber', '99'],
  descriptions: ['Café especial 1kg', 'Jantar', 'Pix de Lucas Prado', 'Ok', ''],
};

const scrubber = () => createTelemetryScrubber(TEXTS, createCounterpartyLabeler('pt-BR'));

describe('createTelemetryScrubber', () => {
  it('turns each name into a label, and the same name into the same number', () => {
    expect(scrubber().text('Você pagou Lucas Prado, Uber e Lucas Prado.')).toBe('Você pagou Contato 1, Contato 2 e Contato 1.');
  });

  it('ignores case and accents', () => {
    expect(scrubber().text('paguei ao JOAO DA SILVA e ao uber')).toBe('paguei ao Contato 1 e ao Contato 2');
  });

  it('handles accents typed as separate marks', () => {
    expect(scrubber().text('Joa\u0303o da Silva pagou')).toBe('Contato 1 pagou');
  });

  it('drops descriptions', () => {
    expect(scrubber().text('Venda: Café especial 1kg, depois jantar.')).toBe('Venda: […], depois […].');
  });

  it('takes the longest match, so a name inside a description goes with it', () => {
    expect(scrubber().text('Foi o Pix de Lucas Prado')).toBe('Foi o […]');
  });

  it('leaves amounts and parts of words alone', () => {
    const text = 'R$ 99,00 em Uberlândia, R$ 1.99 no total.';
    expect(scrubber().text(text)).toBe(text);
    expect(scrubber().text('paguei a 99.')).toBe('paguei a Contato 1.');
  });

  it('keeps descriptions too short to identify anyone', () => {
    expect(scrubber().text('ok')).toBe('ok');
  });

  it('uses the numbers the run already gave', () => {
    const label = createCounterpartyLabeler('en');
    label('Uber');

    expect(createTelemetryScrubber(TEXTS, label).text('Lucas Prado, Uber')).toBe('Contact 2, Contact 1');
  });

  it('cleans every string inside tool input and output', () => {
    const output = { items: [{ counterparty: 'Uber', amountCents: 99, note: 'Jantar' }], text: 'uber', none: null };

    expect(scrubber().value(output)).toEqual({
      items: [{ counterparty: 'Contato 1', amountCents: 99, note: '[…]' }],
      text: 'Contato 1',
      none: null,
    });
    expect(scrubber().value(undefined)).toBeUndefined();
  });

  it('with nothing to hide, returns the text as it is', () => {
    const empty = createTelemetryScrubber({ names: [], descriptions: [] }, createCounterpartyLabeler('pt-BR'));

    expect(empty.text('Seu saldo é R$ 10,00.')).toBe('Seu saldo é R$ 10,00.');
  });
});
