import { readFileSync } from 'node:fs'
import { expect, test as base, type Page } from '@playwright/test'
import { Contract, Interface, Wallet, getBytes, parseEther } from 'ethers'
import { openPage } from '../support/app'
import { attachConsoleCheck, type ConsoleCheck } from '../support/console-check'
import { LOCAL_BASE_URL } from '../support/env'
import { injectWallet, READ_METHODS } from '../support/wallet-bridge'
import {
  assertChain,
  chainId,
  localProvider,
  nodeUrl,
  rpcUrl
} from './chain.mjs'

interface Seed {
  contracts: { Ocean: string }
  genesisHash: string
  fixtureSha256: string
  assets: {
    free: { did: string; datatoken: string }
    paid: {
      did: string
      datatoken: string
      price: string
      quote: string
      fees: { ocean: string; market: string; consumeMarket: string }
    }
  }
}

export const seed: Seed = JSON.parse(
  readFileSync(process.env.MARKET_E2E_SEED, 'utf8')
)
if (!seed.genesisHash) throw new Error('Seed file has no genesisHash')

const calls = new Interface([
  'function approve(address spender, uint256 amount)',
  'function buyFromFreAndOrder((address,uint256,(address,address,uint256,uint8,bytes32,bytes32,uint256,bytes),(address,address,uint256)) o, (address,bytes32,uint256,uint256,address) f)',
  'function buyFromDispenserAndOrder((address,uint256,(address,address,uint256,uint8,bytes32,bytes32,uint256,bytes),(address,address,uint256)) o, address d)'
])

const same = (a?: string, b?: string) =>
  Boolean(a && b) && a.toLowerCase() === b.toLowerCase()

function allowedCall({ to, data, value }: Record<string, string>): string {
  const call = calls.parseTransaction({ data })
  if (!call || BigInt(value || 0) !== 0n) throw new Error('Transaction denied')
  const { free, paid } = seed.assets
  const allowed =
    call.name === 'approve'
      ? same(to, seed.contracts.Ocean) &&
        [free.datatoken, paid.datatoken].some((token) =>
          same(call.args[0], token)
        ) &&
        call.args[1] <= BigInt(paid.quote)
      : call.name === 'buyFromFreAndOrder'
      ? same(to, paid.datatoken)
      : call.name === 'buyFromDispenserAndOrder' && same(to, free.datatoken)
  if (!allowed) throw new Error(`Transaction denied: ${call.name}`)
  return call.name
}

interface LocalWallet {
  address: string
  balance: () => Promise<bigint>
  transactions: string[]
  receipts: () => Promise<{ hash: string; status: string }[]>
}

export const test = base.extend<{
  blocked: string[]
  wallet: LocalWallet
  consoleErrors: ConsoleCheck
}>({
  consoleErrors: [
    async ({ page }, use, testInfo) => {
      const check = attachConsoleCheck(page)
      await use(check)
      if (testInfo.status === testInfo.expectedStatus) return
      const problems = check.problems()
      if (!problems.length) return
      const text = problems.join('\n')
      console.log(`browser errors in "${testInfo.title}":\n${text}`)
      await testInfo.attach('browser-errors', {
        body: text,
        contentType: 'text/plain'
      })
    },
    { auto: true }
  ],
  blocked: [
    async ({ context }, use) => {
      const origins = new Set([LOCAL_BASE_URL, nodeUrl, rpcUrl])
      const blocked: string[] = []
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (
          origins.has(url.origin) ||
          ['data:', 'blob:'].includes(url.protocol)
        )
          return route.continue()
        blocked.push(url.origin)
        return route.abort()
      })
      await context.routeWebSocket('**/*', (socket) => {
        const url = new URL(socket.url())
        url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
        if (origins.has(url.origin)) socket.connectToServer()
        else {
          blocked.push(url.origin)
          socket.close()
        }
      })
      await use(blocked)
      expect(blocked).toEqual([])
    },
    { auto: true }
  ],
  wallet: async ({ page }, use) => {
    const provider = localProvider()
    try {
      const wallet = Wallet.createRandom().connect(provider)
      const verify = () => assertChain(provider, seed.genesisHash)
      await verify()
      const deployer = await provider.getSigner(0)
      const ocean = new Contract(
        seed.contracts.Ocean,
        [
          'function mint(address account, uint256 value)',
          'function balanceOf(address) view returns (uint256)'
        ],
        deployer
      )
      await (
        await deployer.sendTransaction({
          to: wallet.address,
          value: parseEther('1')
        })
      ).wait()
      await (
        await ocean.mint(wallet.address, BigInt(seed.assets.paid.quote) * 2n)
      ).wait()
      const transactions: string[] = []
      const hashes: string[] = []
      await injectWallet(
        page,
        LOCAL_BASE_URL,
        wallet.address,
        chainId,
        async (method, params) => {
          if (READ_METHODS.has(method)) return provider.send(method, params)
          if (
            method === 'personal_sign' &&
            params[1]?.toLowerCase() === wallet.address.toLowerCase()
          ) {
            await verify()
            return wallet.signMessage(getBytes(params[0]))
          }
          if (method === 'eth_sendTransaction') {
            const { from, to, data, value } = params[0]
            if (from?.toLowerCase() !== wallet.address.toLowerCase())
              throw new Error('Invalid sender')
            const name = allowedCall({ to, data, value })
            const tx = await wallet.populateTransaction({ to, data, value })
            await verify()
            const signed = await wallet.signTransaction(tx)
            await verify()
            const hash = await provider.send('eth_sendRawTransaction', [signed])
            hashes.push(hash)
            transactions.push(name)
            return hash
          }
          throw new Error('Wallet method is not allowed')
        }
      )
      await use({
        address: wallet.address,
        balance: () => ocean.balanceOf(wallet.address),
        transactions,
        receipts: () =>
          Promise.all(
            hashes.map(async (hash) => ({
              hash,
              status: (
                await provider.send('eth_getTransactionReceipt', [hash])
              )?.status
            }))
          )
      })
    } finally {
      provider.destroy()
    }
  }
})

export async function openAsset(page: Page, did: string, address: string) {
  await openPage(page, `/asset/${encodeURIComponent(did)}`)
  const wallet = page.getByTestId('wallet-button')
  await expect(wallet).toHaveAccessibleName('Wallet menu')
  await wallet.hover()
  await page.getByRole('button', { name: /Connect web3 wallet/ }).click()
  await page.getByRole('button', { name: 'Connect with Metamask' }).click()
  await expect(wallet.getByTitle(address)).toBeVisible()
  await page.getByTestId('service-select').click()
}

export async function acceptTerms(page: Page) {
  await page.getByRole('checkbox', { name: /Terms and Conditions/ }).check()
  const license = page.getByRole('checkbox', { name: /license terms/i })
  await license.check()
  await license.blur()
}
