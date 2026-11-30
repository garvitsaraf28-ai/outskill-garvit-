import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const alias = { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) };

// The Worker serves dist/client; tests only need the folder to exist.
if (!existsSync('dist/client/index.html')) {
  mkdirSync('dist/client', { recursive: true });
  writeFileSync('dist/client/index.html', '<!doctype html><title>test</title>');
}

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: 'unit', include: ['test/unit/**/*.test.ts'], environment: 'node' },
      },
      {
        resolve: { alias },
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                TEST_MIGRATIONS: await readD1Migrations('./migrations'),
                ENVIRONMENT: 'test',
                APP_ORIGIN: 'http://app.test',
                ALLOWED_EMAIL_DOMAINS: 'example.com',
                DEV_LOGIN: 'true',
                BOOTSTRAP_ADMIN_EMAILS: '',
              },
            },
          })),
        ],
        test: { name: 'worker', include: ['test/worker/**/*.test.ts'], setupFiles: ['test/worker/setup.ts'] },
      },
    ],
  },
});
