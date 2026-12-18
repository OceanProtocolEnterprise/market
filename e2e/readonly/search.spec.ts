import { test, expect } from '../fixtures/test'
import {
  FIXTURE_CHAIN_ID,
  FIXTURE_NODE_URL,
  FREE_DATASET,
  PAGINATION
} from '../fixtures/assets'
import { listedDids, openPage, resultCount } from '../support/app'

test('search by a fixture title finds the asset', async ({ page }) => {
  await openPage(page, '/search')
  await expect(page.getByTestId('asset-teaser-link').first()).toBeVisible()
  const all = await resultCount(page)

  await page.getByTestId('search-input').fill(FREE_DATASET.title)
  await page.getByTestId('search-submit').click()

  await expect(page).toHaveURL(/text=/)
  await expect
    .poll(async () => await resultCount(page), { timeout: 45_000 })
    .toBeLessThan(all)
  await expect
    .poll(async () => await listedDids(page), { timeout: 45_000 })
    .toContain(FREE_DATASET.did)
})

test('a filter narrows the results', async ({ page }) => {
  await openPage(page, '/search')
  const all = await resultCount(page)

  await page.getByRole('checkbox', { name: 'datasets' }).check()
  await expect(page).toHaveURL(/serviceType=dataset/)
  await expect
    .poll(async () => await resultCount(page), { timeout: 45_000 })
    .toBeLessThan(all)

  const datasets = await resultCount(page)
  expect(datasets).toBeGreaterThan(0)
})

test.describe('pagination and sort', () => {
  const search = `/search?${PAGINATION.search}`

  test('page 2 lists different assets than page 1', async ({ page }) => {
    await openPage(page, search)
    const total = await resultCount(page)
    expect(total).toBeGreaterThan(
      PAGINATION.pageSize * (PAGINATION.minPages - 1)
    )

    const first = await listedDids(page)
    expect(first.length).toBe(PAGINATION.pageSize)

    const pagination = page.getByTestId('pagination')
    await pagination.getByRole('button', { name: 'Next page' }).click()
    await expect(page).toHaveURL(/page=2/)
    await expect
      .poll(async () => (await listedDids(page))[0], { timeout: 45_000 })
      .not.toBe(first[0])

    const second = await listedDids(page)
    expect(second.filter((did) => first.includes(did))).toEqual([])
  })

  test('sort changes the first results to the expected order', async ({
    page,
    request
  }) => {
    await openPage(page, search)
    const defaultOrder = await listedDids(page)

    await page.getByRole('radio', { name: 'Published' }).check()
    await page.getByRole('radio', { name: /Ascending/ }).check()
    await expect(page).toHaveURL(/sortOrder=asc/)

    const expected = PAGINATION.createdAscPage1
    await expect
      .poll(async () => (await listedDids(page)).slice(0, expected.length), {
        timeout: 45_000
      })
      .toEqual(expected)
    expect(await listedDids(page)).not.toEqual(defaultOrder)

    await page
      .getByTestId('pagination')
      .getByRole('button', { name: 'Next page' })
      .click()
    await expect(page).toHaveURL(/page=2/)
    const expectedPage2 = PAGINATION.createdAscPage2
    await expect
      .poll(
        async () => (await listedDids(page)).slice(0, expectedPage2.length),
        { timeout: 45_000 }
      )
      .toEqual(expectedPage2)

    // Checks the current descending order against the node while staying on the same page.
    const response = await request.post(
      new URL('/api/query', FIXTURE_NODE_URL).href,
      {
        data: {
          type: 'assets',
          filter: {
            versions: ['5.0.0'],
            chainIds: [FIXTURE_CHAIN_ID],
            nftStates: [0, 1, 4],
            types: ['dataset'],
            excludePriceTypes: ['pool']
          },
          sort: { by: 'created', order: 'desc' },
          page: 2,
          size: PAGINATION.pageSize
        }
      }
    )
    expect(response.ok(), 'descending fixture query succeeded').toBe(true)
    const { results } = (await response.json()) as { results: { id: string }[] }
    const descending = results
      .slice(0, expectedPage2.length)
      .map(({ id }) => id)
    expect(descending).toHaveLength(expectedPage2.length)
    expect(descending).not.toEqual(expectedPage2)

    await page.getByRole('radio', { name: /Descending/ }).check()
    await expect(page).toHaveURL(/sortOrder=desc/)
    await expect(page).toHaveURL(/page=2/)
    await expect
      .poll(async () => (await listedDids(page)).slice(0, descending.length), {
        timeout: 45_000
      })
      .toEqual(descending)
  })
})
