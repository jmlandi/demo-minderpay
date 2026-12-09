/**
 * O que é: configuração do Vitest (o executor de testes).
 * Por que existe: diz onde ficam os testes e garante que o JSX use o motor do Hono.
 * Quem usa: o comando `npm test`.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
  },
});
