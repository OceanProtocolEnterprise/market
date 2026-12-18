import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { acceptTerms, openAsset, seed, test } from './support'

async function downloadedHash(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click()
  ])
  const bytes = await readFile(await download.path())
  return createHash('sha256').update(bytes).digest('hex')
}

test('11: orders the free asset through the UI and downloads it', async ({
  page,
  wallet
}) => {
  await openAsset(page, seed.assets.free.did, wallet.address)
  await acceptTerms(page)
  await page.getByRole('button', { name: 'Get', exact: true }).click()
  expect(await downloadedHash(page)).toBe(seed.fixtureSha256)

  const receipts = await wallet.receipts()
  expect(wallet.transactions).toEqual(['buyFromDispenserAndOrder'])
  expect(receipts.map((receipt) => receipt.status)).toEqual(['0x1'])
  console.log('flow11', JSON.stringify(receipts))
})

test('12: buys the priced asset and pays exactly the quote', async ({
  page,
  wallet
}) => {
  const asset = seed.assets.paid
  await openAsset(page, asset.did, wallet.address)
  const before = await wallet.balance()
  await page.getByRole('button', { name: 'Calculate Total Price' }).click()
  await acceptTerms(page)
  await page.getByRole('button', { name: /^Buy for / }).click()
  expect(await downloadedHash(page)).toBe(seed.fixtureSha256)

  const receipts = await wallet.receipts()
  const delta = before - (await wallet.balance())
  expect(wallet.transactions).toEqual(['approve', 'buyFromFreAndOrder'])
  expect(receipts.map((receipt) => receipt.status)).toEqual(['0x1', '0x1'])
  const { ocean, market, consumeMarket } = asset.fees
  expect(BigInt(asset.quote)).toBe(
    BigInt(asset.price) + BigInt(ocean) + BigInt(market) + BigInt(consumeMarket)
  )
  expect(delta).toBe(BigInt(asset.quote))
  console.log(
    'flow12',
    JSON.stringify({
      receipts: receipts,
      delta: delta.toString(),
      fees: asset.fees
    })
  )
})

test.fixme(
  '13: starts a free compute job',
  {
    annotation: {
      type: 'issue',
      description: 'Compute review requires SSI credential verification.'
    }
  },
  async () => {}
)
