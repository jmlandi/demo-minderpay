/**
 * What it is: the Vitest (test runner) configuration, including code coverage.
 * Why it exists: tells Vitest where the tests live, and which source files count
 *   toward coverage and the minimum coverage CI accepts.
 *   Coverage options: https://vitest.dev/config/coverage
 * Used by: `npm test`, `npm run test:coverage` and the CI workflow (.github/workflows/ci.yml).
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      // Every source file counts, even one no test imports yet (it shows up as 0%).
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        // Process entry points: they run at import time (read .env, open the real database file,
        // start listening or exit the process), so a unit test can't import them safely.
        // Everything they call (createApp, createContainer, runMigrations, the services) is covered on its own.
        'src/server.ts',
        'src/database/reset.ts',
        'src/database/seed.ts',
      ],
      reporter: ['text', 'html', 'json-summary'],
      reportsDirectory: './coverage',
      // Floors, not goals: the baseline measured on 2026-12-10, rounded down, so CI fails when
      // coverage drops. Raise them as tests are added; the target is 90 for each (decision 135).
      // Baseline (264 tests): lines 94.42, branches 80.98, functions 94.00, statements 92.80.
      // Branch push (454 tests): lines 97.34, branches 90.27, functions 97.84, statements 97.96.
      thresholds: {
        lines: 97,
        branches: 90,
        functions: 97,
        statements: 97,
      },
    },
  },
});
