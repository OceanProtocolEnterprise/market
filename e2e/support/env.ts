export const LOCAL_PORT = 8008
export const LOCAL_BASE_URL = `http://127.0.0.1:${LOCAL_PORT}`

export function resolveBaseUrl(): string {
  const url = new URL(process.env.E2E_BASE_URL || LOCAL_BASE_URL)
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !['http:', 'https:'].includes(url.protocol)
  ) {
    throw new Error('E2E_BASE_URL must use HTTP or HTTPS on a loopback host')
  }
  return url.origin
}

export const STAGE_ENV = {
  NEXT_PUBLIC_PROVIDER_URL: 'https://ocean-node-vm3.oceanenterprise.io',
  NEXT_PUBLIC_SSI_ENABLED: 'true',
  NEXT_PUBLIC_SSI_WALLET_API: 'https://wallet2.demo.oceanenterprise.io',
  NEXT_PUBLIC_MARKET_FEE_ADDRESS: '0x0dB00A90dEee402256cB1Df89F3E14d6B9130fdd',
  NEXT_PUBLIC_METADATACACHE_URI:
    '["https://ocean-node-vm3.oceanenterprise.io"]',
  NEXT_PUBLIC_ALLOWED_ERC20_ADDRESSES:
    '{"11155111":["0x08210F9170F89Ab7658F0B5E3fF39b0E03C594D4"]}',
  NEXT_PUBLIC_NODE_URI_MAP:
    '{"11155111":"https://ethereum-sepolia-rpc.publicnode.com"}'
}
