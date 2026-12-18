import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import addresses from '../../scripts/load-development-addresses.cjs'
import {
  assertChain,
  chainId,
  localProvider,
  nodeUrl,
  readContracts,
  rpcUrl
} from './chain.mjs'
import { MARKET_FEE, seed } from './seed.mjs'

async function run(command, args, env) {
  const child = spawn(command, args, { env, stdio: 'inherit' })
  const abort = (signal) => child.kill(signal)
  process.on('SIGINT', abort).on('SIGTERM', abort)
  try {
    const [code, signal] = await once(child, 'exit')
    if (code !== 0) throw new Error(`${command} exited with ${signal || code}`)
  } finally {
    process.off('SIGINT', abort).off('SIGTERM', abort)
  }
}

async function waitForNode() {
  for (let attempt = 0; attempt < 120; attempt++) {
    const response = await fetch(nodeUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(1000)
    }).catch(() => null)
    if (response?.ok && (await response.json()).id) return
    await delay(1000)
  }
  throw new Error(`Ocean Node did not become ready at ${nodeUrl}`)
}

const path = await mkdtemp(join(tmpdir(), 'market-e2e-'))
const bytes = await readFile(new URL('./dataset.csv', import.meta.url))
const server = createServer((request, response) => {
  if (request.url !== '/dataset.csv') return response.writeHead(404).end()
  response
    .writeHead(200, {
      'Content-Type': 'text/csv',
      'Content-Length': bytes.length
    })
    .end(bytes)
})
const provider = localProvider()
try {
  const genesisHash = await assertChain(provider)
  const contracts = readContracts()
  await waitForNode()
  const deployer = await provider.getSigner(0)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const fixtureUrl = `http://localhost:${server.address().port}/dataset.csv`
  const fixtures = await seed({
    contracts,
    deployer,
    provider,
    nodeUrl,
    fixtureUrl
  })
  const seedPath = join(path, 'seed.json')
  await writeFile(seedPath, JSON.stringify({ ...fixtures, genesisHash }))
  const env = {
    ...process.env,
    ...addresses.developmentAddressEnv(contracts),
    MARKET_E2E_SEED: seedPath,
    SKIP_NETWORK_METADATA: 'true',
    NEXT_PUBLIC_PROVIDER_URL: nodeUrl,
    NEXT_PUBLIC_METADATACACHE_URI: JSON.stringify([nodeUrl]),
    NEXT_PUBLIC_NODE_URI_INDEXED: nodeUrl,
    NEXT_PUBLIC_NODE_URI: rpcUrl,
    NEXT_PUBLIC_NODE_URI_MAP: JSON.stringify({ [chainId]: rpcUrl }),
    NEXT_PUBLIC_ALLOWED_ERC20_ADDRESSES: JSON.stringify({
      [chainId]: [contracts.Ocean]
    }),
    NEXT_PUBLIC_MARKET_FEE_ADDRESS: MARKET_FEE,
    NEXT_PUBLIC_CONSUME_MARKET_ORDER_FEE_MAP: '{}',
    NEXT_PUBLIC_CONSUME_MARKET_FEE: '0',
    NEXT_PUBLIC_ENCRYPT_ASSET: 'false',
    NEXT_PUBLIC_SSI_ENABLED: 'false',
    NEXT_PUBLIC_SSI_WALLET_API: nodeUrl,
    NEXT_PUBLIC_AUTH_ENABLED: 'false'
  }
  delete env.E2E_BASE_URL
  delete env.NEXT_PUBLIC_MARKET_DEVELOPMENT
  await run('npm', ['run', 'build'], env)
  await run(
    'npx',
    ['playwright', 'test', '--project=local', ...process.argv.slice(2)],
    env
  )
} finally {
  provider.destroy()
  server.close()
  await rm(path, { recursive: true, force: true })
}
