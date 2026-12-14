import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  driver: 'expo',
  schema: './src/infra/db/schema.ts',
  out: './src/infra/db/migrations',
});
