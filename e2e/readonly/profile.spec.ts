import { test, expect } from '../fixtures/test'
import { openPage } from '../support/app'

// Checks that a signed-out profile request returns to the home page.
test('/profile without a wallet does not show a profile', async ({ page }) => {
  await openPage(page, '/profile')

  await expect(page).not.toHaveURL(/\/profile/)
  await expect(page.getByText('My Profile')).toHaveCount(0)
  await expect(
    page.getByTestId('header-menu').getByRole('button', { name: 'Wallet menu' })
  ).toBeVisible()
})
