// Defines the stage fixtures and permits a DID override for each asset.

const { env } = process

export const FIXTURE_NODE_URL =
  env.E2E_NODE_URL || 'https://ocean-node-vm3.oceanenterprise.io'
export const FIXTURE_CHAIN_ID = Number(env.E2E_CHAIN_ID || 11155111)

export interface FixtureAsset {
  did: string
  title: string
  type: 'dataset' | 'algorithm'
  priceLabel: string
  // Access duration in seconds. Zero grants permanent access.
  timeoutSeconds: number
}

function pick(name: string, fallback: string): string {
  return env[`E2E_FIXTURE_${name}`] || fallback
}

export const FREE_DATASET: FixtureAsset = {
  did: pick(
    'FREE_DATASET',
    'did:ope:f0c67f506e297f28116f1c4009085f2bbc632ff65f1883e9a5f15deb7ca1f56a'
  ),
  title: 'Asset with new fonts',
  type: 'dataset',
  priceLabel: 'Free',
  timeoutSeconds: 86400
}

// Fixed-price dataset with a 24-hour access window.
export const PRICED_DATASET: FixtureAsset = {
  did: pick(
    'PRICED_DATASET',
    'did:ope:34cf0641691bc2172ecd5e78f619b5dea77a1247521b57b18731e92e4b298ab8'
  ),
  title: 'dataset-Dcat-v1',
  type: 'dataset',
  priceLabel: '1.0 EURC',
  timeoutSeconds: 86400
}

export const COMPUTE_DATASET: FixtureAsset = {
  did: pick(
    'COMPUTE_DATASET',
    'did:ope:bd4d9e2f7d6f6b4fcef25bd954570d81b16caefe2f6b6dc7033012faad61ed02'
  ),
  title: 'Dataset deltadao',
  type: 'dataset',
  priceLabel: 'Free',
  timeoutSeconds: 0
}

export const ALLOWED_ALGORITHM: FixtureAsset = {
  did: pick(
    'ALLOWED_ALGORITHM',
    'did:ope:32877a1da82c482341ef0999dd3d55166c1ebcf9785c83279e8adc2fa373c1f6'
  ),
  title: 'algo deltadao',
  type: 'algorithm',
  priceLabel: 'Free',
  timeoutSeconds: 0
}

// Pins the leading DIDs on the first two pages of stage datasets, oldest first.
export const PAGINATION = {
  search: 'serviceType=dataset',
  minPages: 2,
  pageSize: 21,
  createdAscPage1: [
    'did:ope:11349ad9372801fd72a66a2028945de68b755f407ffe74e9d55c29af26cfe3b6',
    'did:ope:657d6cc23a43fe7f1d391efe74f90dfe7c1427a61275bb305f6c8aff90a79268',
    'did:ope:677dc28be6c927a8b9efe48640e3c09bdab889e581ce906c6bc6bc275b3d20d6',
    'did:ope:fef858ce0d114e969edfcf1239e8bf1b762cfb7b1340b43319cc6b1502a00173',
    'did:ope:56cfb88fc59155a56acb87340b1c6651e17285073f6a00549a0d305f046912b6'
  ],
  createdAscPage2: [
    'did:ope:ea470f182e7cddcb7f2b7527bf68be6a5bb8a8a287db39bffa6133f0a0212ef5',
    'did:ope:41d3107097123815d86da481a3024fda6d5da2a6263e8474a310c4fb455e62e6'
  ]
}

export const INACTIVE_ALGORITHM: FixtureAsset = {
  did: pick(
    'INACTIVE_ALGORITHM',
    'did:ope:9e75b017ec9434930020d3686945f209fa6200832ec0d90eccea954b186f3110'
  ),
  title: 'Test algo private',
  type: 'algorithm',
  priceLabel: 'Free',
  timeoutSeconds: 0
}
