import { defineConfig, devices } from '@playwright/test'
import { LOCAL_PORT, resolveBaseUrl, STAGE_ENV } from './e2e/support/env'

const local = Boolean(process.env.MARKET_E2E_SEED)
const baseURL = resolveBaseUrl()

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  fullyParallel: !local,
  workers: local ? 1 : 2,
  retries: !local && process.env.CI ? 1 : 0,
  reporter: local ? [['list']] : [['list'], ['html', { open: 'never' }]],
  timeout: local ? 240_000 : 90_000,
  expect: { timeout: local ? 60_000 : 30_000 },
  use: { ...devices['Desktop Chrome'], baseURL, serviceWorkers: 'block' },
  projects: local
    ? [{ name: 'local', testDir: './e2e/local' }]
    : [
        {
          name: 'readonly',
          testDir: './e2e/readonly',
          use: { screenshot: 'only-on-failure' }
        },
        { name: 'wallet-ui', testDir: './e2e/wallet-ui' }
      ],
  webServer:
    local || !process.env.E2E_BASE_URL
      ? {
          command: `${
            local ? '' : 'npm run build && '
          }npx next start -H 127.0.0.1 -p ${LOCAL_PORT}`,
          url: baseURL,
          env: local
            ? undefined
            : { ...STAGE_ENV, SKIP_NETWORK_METADATA: 'true' },
          timeout: local ? 120_000 : 900_000,
          reuseExistingServer: false,
          stdout: 'pipe',
          stderr: 'pipe'
        }
      : undefined
})
