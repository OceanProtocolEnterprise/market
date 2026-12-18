import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { Wallet } from 'ethers'
import {
  addressFile,
  assertChain,
  chainId,
  localProvider,
  nodeUrl,
  readContracts,
  rpcUrl
} from './chain.mjs'

const provider = localProvider()
try {
  await assertChain(provider)
} finally {
  provider.destroy()
}

const { Ocean } = readContracts()
const child = spawn('npm', ['run', 'start'], {
  cwd: resolve(process.argv[2] || 'ocean-node'),
  stdio: 'inherit',
  env: {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ADDRESS_FILE: resolve(addressFile),
    PRIVATE_KEY: Wallet.createRandom().privateKey,
    JWT_SECRET: Wallet.createRandom().privateKey,
    HTTP_API_PORT: new URL(nodeUrl).port || '80',
    INTERFACES: '["HTTP","INDEXER"]',
    MAX_REQ_PER_MINUTE: '6000',
    MAX_CONNECTIONS_PER_MINUTE: '6000',
    IS_ENTERPRISE: 'true',
    RPCS: JSON.stringify({
      [chainId]: {
        rpc: rpcUrl,
        chainId,
        network: 'development',
        chunkSize: 100
      }
    }),
    INDEXER_NETWORKS: JSON.stringify([chainId]),
    INDEXER_INTERVAL: '1000',
    FEE_TOKENS: JSON.stringify({ [chainId]: Ocean }),
    FEE_AMOUNT: '{"amount":0,"unit":"MB"}',
    SKIP_FEE_TOKEN_VALIDATION: 'true',
    DB_TYPE: 'elasticsearch',
    DB_URL: process.env.BARGE_DB_URL || 'http://127.0.0.1:9200',
    DB_USERNAME: 'elastic',
    DB_PASSWORD: 'changeme',
    OTEL_SDK_DISABLED: 'true',
    SERVICE_HF_CLIENT_PATCH: 'false',
    GPU_METRICS: 'off',
    P2P_BOOTSTRAP_NODES: '[]',
    ELASTICSEARCH_SNIFF_ON_START: 'false',
    ELASTICSEARCH_SNIFF_ON_CONNECTION_FAULT: 'false',
    ELASTICSEARCH_SNIFF_INTERVAL: 'false',
    ALLOWED_PRIVATE_URL_RANGES: '["127.0.0.1/32"]'
  }
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal))
}
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
