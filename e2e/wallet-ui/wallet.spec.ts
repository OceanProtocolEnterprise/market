import type { Page, Request } from '@playwright/test'
import { getAddress } from 'ethers'
import {
  ALLOWED_ALGORITHM,
  COMPUTE_DATASET,
  FIXTURE_NODE_URL,
  INACTIVE_ALGORITHM
} from '../fixtures/assets'
import { expect, test } from '../fixtures/test'
import { openPage } from '../support/app'
import {
  assertSsiSessionNotPersisted,
  connectSsiWallet,
  keepSsiSessionInMemory
} from '../support/ssi-wallet'
import { attachWalletBridge } from '../support/wallet-bridge'

async function connectWallet(page: Page, address: string): Promise<void> {
  const wallet = page.getByTestId('wallet-button')
  await expect(wallet).toHaveAccessibleName('Wallet menu')
  await wallet.hover()
  await page.getByRole('button', { name: /Connect web3 wallet/ }).click({
    timeout: 15_000
  })
  await page.getByRole('button', { name: 'Connect with Metamask' }).click()
  await expect(wallet.getByTitle(getAddress(address))).toBeVisible()
}

test('connects the injected wallet and displays the account in the header', async ({
  page
}) => {
  const { address } = await attachWalletBridge(page)
  await openPage(page, '/')
  await connectWallet(page, address)
})

test('offers Sepolia when the connected wallet is on an unsupported network', async ({
  page
}) => {
  const { address } = await attachWalletBridge(page, 1)
  await openPage(page, '/')
  await connectWallet(page, address)
  const warning = page.getByRole('dialog', { name: 'Network Not Supported' })
  await expect(warning.getByText(/Ethereum Mainnet \(1\)/)).toBeVisible()
  await expect(
    warning.getByRole('button', { name: 'Ethereum Sepolia (11155111)' })
  ).toBeEnabled()
})

test('renders both profile routes for the connected account', async ({
  page
}) => {
  const { address } = await attachWalletBridge(page)
  await openPage(page, '/')
  await connectWallet(page, address)

  for (const path of ['/profile', `/profile/${address}`]) {
    await page.goto(path)
    await expect(page.getByText(address, { exact: true })).toBeVisible()
    await expect(page).toHaveURL((url) => url.pathname === path)
  }
})

test('selects an active algorithm and initializes compute from Review', async ({
  page,
  baseURL
}) => {
  test.slow()
  const wallet = await attachWalletBridge(page)
  let jobSubmissions = 0
  let initialization = 'the app did not send the compute initialization request'
  const providerOrigin = new URL(FIXTURE_NODE_URL).origin
  const isInitialization = (request: Request) =>
    request.method() === 'POST' &&
    request.url() === `${providerOrigin}/api/services/initializeCompute`
  page.on('request', (request) => {
    if (isInitialization(request))
      initialization = 'the stage request had no response'
    const { pathname } = new URL(request.url())
    if (
      request.method() === 'POST' &&
      ['/api/services/compute', '/api/services/freeCompute'].includes(pathname)
    ) {
      jobSubmissions++
    }
  })
  page.on('requestfailed', (request) => {
    if (isInitialization(request))
      initialization = 'Chromium reported a failed stage request'
  })
  await keepSsiSessionInMemory(page, new URL(baseURL).origin)
  await openPage(page, `/asset/${encodeURIComponent(COMPUTE_DATASET.did)}`)
  await connectWallet(page, wallet.address)
  try {
    await connectSsiWallet(page)
  } finally {
    await assertSsiSessionNotPersisted(page)
    expect(wallet.transactionAttempts()).toBe(0)
  }
  await page.getByTestId('service-select').click()
  const start = page.getByRole('button', { name: 'Start Compute', exact: true })
  await expect(start).toBeEnabled()
  await start.click()

  const heading = (name: string) =>
    page.getByRole('heading', { name, exact: true })
  const next = page.getByRole('button', { name: 'Continue', exact: true })
  const step = (name: RegExp) =>
    expect(page.getByRole('button', { name })).toHaveAttribute(
      'aria-current',
      'step'
    )
  await step(/^Step 1: Select Algorithm/)
  const search = page.getByPlaceholder('Search for Datasets')
  await search.fill(ALLOWED_ALGORITHM.did)
  await expect(heading(ALLOWED_ALGORITHM.title)).toBeVisible()
  await search.fill(INACTIVE_ALGORITHM.did)
  await expect(page.getByText('No datasets found.')).toBeVisible()
  await expect(heading(INACTIVE_ALGORITHM.title)).toHaveCount(0)
  await search.fill(ALLOWED_ALGORITHM.did)
  await expect(heading(ALLOWED_ALGORITHM.title)).toBeVisible()
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await next.click()

  await step(/^Step 2: Select Services/)
  await next.click()
  await step(/^Step 3: Preview Selected Datasets & Services/)
  await next.click()

  await step(/^Step \d+: Select C2D Environment/)
  await page
    .getByRole('button', { name: 'Select', exact: true })
    .first()
    .click()
  await next.click()
  await step(/^Step \d+: C2D Environment Configuration/)
  await page.getByText('Free compute resources', { exact: true }).click()
  await next.click()
  await step(/^Step \d+: Job Results Storage/)
  await next.click()

  await step(/^Step \d+: Review/)
  await expect(
    page.getByText('Review and Purchase', { exact: true })
  ).toBeVisible()
  const verified = page.getByRole('button', { name: 'Verified', exact: true })
  for (const [index, asset] of [COMPUTE_DATASET, ALLOWED_ALGORITHM].entries()) {
    const checkCredentials = page.getByRole('button', {
      name: 'Check Credentials',
      exact: true
    })
    const [verification] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            '/api/services/initializePSVerification' &&
          response.request().method() === 'POST' &&
          response.request().postDataJSON().documentId === asset.did,
        { timeout: 45_000 }
      ),
      checkCredentials.first().click()
    ])
    expect(
      verification.ok(),
      'the stage node accepted signed Review verification'
    ).toBe(true)
    const { consumerAddress, signature } = verification.request().postDataJSON()
    expect(consumerAddress.toLowerCase()).toBe(wallet.address.toLowerCase())
    expect(
      /^0x[0-9a-f]{130}$/i.test(signature),
      'Review sent a wallet signature'
    ).toBe(true)
    await expect(verified).toHaveCount(index + 1)
  }
  await page.getByRole('checkbox', { name: /Terms and Conditions/ }).check()
  await page.getByRole('checkbox', { name: /license terms/ }).check()
  const calculate = page.getByRole('button', { name: 'Calculate Extra Fees' })
  await expect(calculate).toBeEnabled()
  // Moves focus off the checkbox before clicking the Review button.
  test.info().annotations.push({
    type: 'issue',
    description: 'WizardActions remounts its buttons on every render'
  })
  await page.getByRole('checkbox', { name: /license terms/ }).blur()
  const [response] = await Promise.all([
    page
      .waitForResponse((response) => isInitialization(response.request()), {
        timeout: 60_000
      })
      .catch((cause) => {
        throw new Error(
          `Compute initialization did not complete because ${initialization}`,
          {
            cause
          }
        )
      }),
    calculate.click()
  ])
  expect(
    response.ok(),
    `Stage compute initialization returned HTTP ${response.status()}`
  ).toBe(true)
  expect(response.request().postDataJSON().consumerAddress.toLowerCase()).toBe(
    wallet.address.toLowerCase()
  )
  await expect(
    page.getByText('Compute provider initialized successfully.')
  ).toBeVisible()
  await assertSsiSessionNotPersisted(page)
  expect(wallet.transactionAttempts()).toBe(0)
  expect(jobSubmissions).toBe(0)
})
