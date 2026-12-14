import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@domain': path.resolve(__dirname, 'src/domain'),
      '@infra': path.resolve(__dirname, 'src/infra'),
      '@app': path.resolve(__dirname, 'src/application'),
      '@ui': path.resolve(__dirname, 'src/ui'),
      '@i18n': path.resolve(__dirname, 'src/i18n'),
      '@modules': path.resolve(__dirname, 'modules'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/types.ts', 'src/domain/ports.ts'],
      thresholds: {
        branches: 85,
      },
    },
  },
});
