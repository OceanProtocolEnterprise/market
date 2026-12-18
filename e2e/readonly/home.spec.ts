import { test, expect } from '../fixtures/test'
import { openPage } from '../support/app'

test('home page shows the header, the search box and the feature sections', async ({
  page
}) => {
  await openPage(page, '/')

  await expect(page).toHaveTitle(/Ocean Protocol Enterprise/)
  const header = page.getByTestId('header-menu')
  await expect(header).toBeVisible()
  await expect(header.getByRole('link').first()).toBeVisible()
  await expect(header.getByTestId('wallet-button')).toBeVisible()
  await expect(
    header.getByRole('button', { name: 'Wallet menu' })
  ).toBeVisible()

  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Ocean Enterprise Demonstration Marketplace'
    })
  ).toBeVisible()
  await expect(page.getByTestId('search-input')).toBeVisible()
  await expect(page.getByTestId('search-submit')).toBeVisible()

  const features = page.getByTestId('home-features')
  await expect(features).toBeVisible()
  await expect(
    features.getByRole('heading', { name: 'Self Sovereign Identity (SSI)' })
  ).toBeVisible()
  await expect(features.getByRole('heading')).toHaveCount(4)
})
