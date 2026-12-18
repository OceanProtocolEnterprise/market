import type { Page } from '@playwright/test'
import { expect } from '../fixtures/test'

const SSI_WALLET_ORIGIN = 'https://wallet2.demo.oceanenterprise.io'
const SSI_STORAGE_KEYS = [
  'sessionToken',
  'verifierSessionId',
  'cachedCredentials',
  'credentialSelectionStorage'
]

export async function keepSsiSessionInMemory(
  page: Page,
  origin: string
): Promise<void> {
  await page.addInitScript(
    ({ origin, keys }) => {
      if (window !== window.top || location.origin !== origin) return
      // Keeps SSI session keys in the current document during the normal wallet flow.
      const current = new Map<string, string>()
      const { getItem, setItem, removeItem } = Storage.prototype
      Storage.prototype.getItem = function (key) {
        if (this === localStorage && keys.includes(key)) {
          return current.get(key) ?? null
        }
        return getItem.call(this, key)
      }
      Storage.prototype.setItem = function (key, value) {
        if (this === localStorage && keys.includes(key)) {
          current.set(key, value)
          return
        }
        setItem.call(this, key, value)
      }
      Storage.prototype.removeItem = function (key) {
        if (this === localStorage && keys.includes(key)) {
          current.delete(key)
          return
        }
        removeItem.call(this, key)
      }
    },
    { origin, keys: SSI_STORAGE_KEYS }
  )
}

export async function assertSsiSessionNotPersisted(page: Page): Promise<void> {
  const persisted = await page.evaluate((keys) => {
    const storedKeys = Object.keys(window.localStorage)
    return keys.some((key) => storedKeys.includes(key))
  }, SSI_STORAGE_KEYS)
  expect(persisted, 'SSI session data reached persistent browser storage').toBe(
    false
  )
}

export async function connectSsiWallet(page: Page): Promise<void> {
  const runtime = await page.evaluate((expectedOrigin) => {
    const config = window.__RUNTIME_CONFIG__
    return {
      wallet2: config?.NEXT_PUBLIC_SSI_WALLET_API === expectedOrigin,
      ssiEnabled: config?.NEXT_PUBLIC_SSI_ENABLED === 'true',
      oidcOff:
        config?.NEXT_PUBLIC_AUTH_ENABLED !== 'true' &&
        !Object.keys(config ?? {}).some((key) =>
          key.startsWith('NEXT_PUBLIC_OIDC_')
        )
    }
  }, SSI_WALLET_ORIGIN)
  expect(
    runtime,
    'the served market runtime must use wallet2 with OIDC off'
  ).toEqual({
    wallet2: true,
    ssiEnabled: true,
    oidcOff: true
  })

  const dialog = page.getByRole('dialog', { name: 'SSI Wallet API' })
  await expect(dialog).toBeVisible()
  const trustedInput = await dialog
    .getByRole('textbox', { name: 'API URL:' })
    .inputValue()
  expect(
    trustedInput === SSI_WALLET_ORIGIN,
    'the SSI dialog must point to wallet2 before signing'
  ).toBe(true)

  async function walletResponse(path: string, method: string, phase: string) {
    const response = await page.waitForResponse(
      (response) =>
        response.url() === `${SSI_WALLET_ORIGIN}${path}` &&
        response.request().method() === method,
      { timeout: 45_000 }
    )
    expect(
      response.request().redirectedFrom() === null,
      `${phase} redirected`
    ).toBe(true)
    expect(response.ok(), `${phase} returned HTTP ${response.status()}`).toBe(
      true
    )
    return response
  }

  const [, , walletsResponse] = await Promise.all([
    walletResponse('/wallet-api/auth/account/web3/nonce', 'GET', 'SSI nonce'),
    walletResponse(
      '/wallet-api/auth/account/web3/signed',
      'POST',
      'SSI signed login'
    ),
    walletResponse(
      '/wallet-api/wallet/accounts/wallets',
      'GET',
      'SSI wallet listing'
    ),
    dialog
      .getByRole('button', { name: 'Set SSI Wallet API & Connect SSI' })
      .click()
  ])
  const { wallets } = await walletsResponse.json()
  expect(
    Array.isArray(wallets) && wallets.length > 0,
    'wallet2 authenticated the ephemeral account but returned no SSI wallet'
  ).toBe(true)
  await expect(dialog).toBeHidden()
}
