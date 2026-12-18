import { expect } from '@playwright/test'
import { openPage } from '../support/app'
import { test } from './support'

test('the Market page only requests the local stack', async ({
  page,
  blocked
}) => {
  await openPage(page, '/')
  await expect(page.getByTestId('search-input')).toBeVisible()
  expect(blocked).toEqual([])
})
