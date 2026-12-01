import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Tests run inside the real Workers runtime against LOCAL, throw-away D1 and R2
// (Miniflare). No Cloudflare account, no network and no production binding is involved.
export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.jsonc', environment: 'dev' },
      miniflare: {
        bindings: {
          PREVIEW_ACCESS_KEY: 'test-preview-key',
          INTAKE_SECRET: 'test-intake-secret-0123456789abcdef',
          SETUP_TOKEN: 'test-setup-token-0123456789abcdef',
          STRIPE_MODE: 'test',
          STRIPE_SECRET_KEY: 'sk_test_not_a_real_key',
          STRIPE_WEBHOOK_SECRET: 'whsec_test_secret',
          // What `wrangler d1 migrations apply` would run — compared with the app's own runner.
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
        },
      },
    }),
  ],
  test: { include: ['test/**/*.test.ts'], testTimeout: 20_000 },
}));
