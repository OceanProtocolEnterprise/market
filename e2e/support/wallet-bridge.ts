import type { Page } from '@playwright/test'
import { getBytes, JsonRpcProvider, Wallet } from 'ethers'
import { FIXTURE_CHAIN_ID } from '../fixtures/assets'
import { resolveBaseUrl, STAGE_ENV } from './env'

export const READ_METHODS = new Set([
  'eth_blockNumber',
  'eth_call',
  'eth_estimateGas',
  'eth_feeHistory',
  'eth_gasPrice',
  'eth_getBalance',
  'eth_getBlockByHash',
  'eth_getBlockByNumber',
  'eth_getCode',
  'eth_getLogs',
  'eth_getStorageAt',
  'eth_getTransactionByHash',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_maxPriorityFeePerGas',
  'net_version'
])

export async function injectWallet(
  page: Page,
  origin: string,
  address: string,
  chainId: number,
  handle: (method: string, params: any[]) => Promise<unknown>
) {
  let connected = false
  await page.exposeBinding('__E2E_walletRequest', async (source, request) => {
    const { method, params = [] } = request ?? {}
    if (
      source.frame !== page.mainFrame() ||
      URL.parse(source.frame.url())?.origin !== origin ||
      typeof method !== 'string' ||
      !Array.isArray(params)
    ) {
      throw new Error('Invalid wallet request')
    }
    if (method === 'eth_chainId') return `0x${chainId.toString(16)}`
    if (method === 'eth_requestAccounts') connected = true
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') {
      return connected ? [address] : []
    }
    if (!connected && !READ_METHODS.has(method)) {
      throw new Error('Connect the test wallet before signing')
    }
    return handle(method, params)
  })
  await page.addInitScript((appOrigin) => {
    if (window !== window.top || location.origin !== appOrigin) return
    const provider = {
      isMetaMask: true,
      isConnected: () => true,
      request: (args: unknown) => (window as any).__E2E_walletRequest(args),
      on: () => provider,
      removeListener: () => provider
    }
    Object.defineProperty(window, 'ethereum', { value: provider })
  }, origin)
}

export async function attachWalletBridge(
  page: Page,
  chainId = FIXTURE_CHAIN_ID
) {
  const rpcUrl = JSON.parse(
    process.env.NEXT_PUBLIC_NODE_URI_MAP || STAGE_ENV.NEXT_PUBLIC_NODE_URI_MAP
  )[FIXTURE_CHAIN_ID]
  const rpc = new JsonRpcProvider(rpcUrl, FIXTURE_CHAIN_ID, {
    staticNetwork: true
  })
  page.once('close', () => rpc.destroy())
  const wallet = Wallet.createRandom()
  let sendAttempts = 0

  await injectWallet(
    page,
    resolveBaseUrl(),
    wallet.address,
    chainId,
    async (method, params) => {
      if (READ_METHODS.has(method)) return rpc.send(method, params)
      if (method === 'eth_sendTransaction') {
        sendAttempts++
        throw new Error('Wallet UI cannot send transactions')
      }
      if (
        method === 'personal_sign' &&
        params[1]?.toLowerCase() === wallet.address.toLowerCase()
      ) {
        return wallet.signMessage(getBytes(params[0]))
      }
      if (
        method === 'eth_signTypedData_v4' &&
        params[0]?.toLowerCase() === wallet.address.toLowerCase()
      ) {
        const { domain, types, message } = JSON.parse(params[1])
        delete types.EIP712Domain
        return wallet.signTypedData(domain, types, message)
      }
      throw new Error('Wallet method is not allowed')
    }
  )

  return { address: wallet.address, transactionAttempts: () => sendAttempts }
}
