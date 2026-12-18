import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { getAddress, JsonRpcProvider } from 'ethers'
import constants from './constants.cjs'

export const { chainId } = constants
export const addressFile =
  process.env.ADDRESS_FILE ||
  join(homedir(), '.ocean/ocean-contracts/artifacts/address.json')

function loopback(value) {
  const url = new URL(value)
  if (
    url.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error('Local flows require loopback HTTP endpoints')
  }
  return url.origin
}

export const rpcUrl = loopback(
  process.env.BARGE_RPC_URL || 'http://127.0.0.1:8545'
)
export const nodeUrl = loopback(
  process.env.OCEAN_NODE_URL || 'http://127.0.0.1:8001'
)

export function readContracts() {
  const { development } = JSON.parse(readFileSync(addressFile, 'utf8'))
  for (const key of [
    'Ocean',
    'ERC721Factory',
    'FixedPriceEnterprise',
    'Dispenser',
    'Router',
    'AccessListFactory',
    'EnterpriseEscrow',
    'EnterpriseFeeCollector',
    'OPFCommunityFeeCollector'
  ]) {
    development[key] = getAddress(development[key])
  }
  return development
}

export function localProvider() {
  return new JsonRpcProvider(rpcUrl, chainId, {
    staticNetwork: true,
    cacheTimeout: -1
  })
}

export async function assertChain(provider, expectedGenesis) {
  const id = await provider.send('eth_chainId', [])
  if (Number(id) !== chainId)
    throw new Error(`Local flows require chain ${chainId}`)
  const genesis = await provider.send('eth_getBlockByNumber', ['0x0', false])
  if (!genesis?.hash || (expectedGenesis && genesis.hash !== expectedGenesis)) {
    throw new Error('The local chain genesis does not match the seed')
  }
  return genesis.hash
}
