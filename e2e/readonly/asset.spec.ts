import { test, expect } from '../fixtures/test'
import {
  ALLOWED_ALGORITHM,
  COMPUTE_DATASET,
  FREE_DATASET,
  INACTIVE_ALGORITHM,
  PRICED_DATASET,
  type FixtureAsset
} from '../fixtures/assets'
import { openPage } from '../support/app'

interface Case {
  name: string
  asset: FixtureAsset
  serviceType: 'access' | 'compute'
}

const cases: Case[] = [
  {
    name: 'free dataset',
    asset: FREE_DATASET,
    serviceType: 'access'
  },
  {
    name: 'priced dataset',
    asset: PRICED_DATASET,
    serviceType: 'access'
  },
  {
    name: 'compute dataset',
    asset: COMPUTE_DATASET,
    serviceType: 'compute'
  },
  {
    name: 'algorithm',
    asset: ALLOWED_ALGORITHM,
    serviceType: 'compute'
  }
]

for (const { name, asset, serviceType } of cases) {
  test(`asset page of the ${name} shows title, price and actions`, async ({
    page
  }) => {
    await openPage(page, `/asset/${asset.did}`)

    const title = page.getByTestId('asset-title')
    await expect(title).toHaveText(asset.title)
    const details = page.getByRole('article').filter({ has: title })
    await expect(details.getByText(asset.type, { exact: true })).toBeVisible()
    await expect(page.getByText('No account connected')).toBeVisible()

    const card = page.getByTestId('service-card').first()
    await expect(card).toBeVisible()
    await expect(card).toContainText(`Price: ${asset.priceLabel}`, {
      ignoreCase: true
    })
    await expect(card).toContainText(`Type: ${serviceType}`)
    await expect(card.getByTestId('service-select')).toBeDisabled()
  })
}

test('asset page of the inactive algorithm cannot be ordered', async ({
  page
}) => {
  await openPage(page, `/asset/${INACTIVE_ALGORITHM.did}`)

  await expect(page.getByTestId('asset-title')).toHaveText(
    INACTIVE_ALGORITHM.title
  )
  await expect(page.getByText('Services cannot be ordered.')).toBeVisible()
  await expect(page.getByTestId('service-card')).toHaveCount(0)
})

test('compute dataset: Start Compute is not available while signed out', async ({
  page
}) => {
  await openPage(page, `/asset/${COMPUTE_DATASET.did}`)

  const card = page.getByTestId('service-card').first()
  await expect(card).toContainText('compute')
  const select = card.getByTestId('service-select')
  await expect(select).toBeDisabled()

  await card.click({ force: true })
  await expect(page.getByRole('button', { name: 'Start Compute' })).toHaveCount(
    0
  )
  await expect(page.getByText('Choose service to see Price:')).toBeVisible()
})
