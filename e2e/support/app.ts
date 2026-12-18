import { expect, type Page } from '@playwright/test'

export async function dismissCookieBanner(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Got it' })
  try {
    await button.click({ timeout: 5_000 })
  } catch {}
}

export async function openPage(page: Page, path: string): Promise<void> {
  await page.goto(path)
  await dismissCookieBanner(page)
}

export async function listedDids(page: Page): Promise<string[]> {
  const links = page.getByTestId('asset-teaser-link')
  await expect(links.first()).toBeVisible()
  const hrefs = await links.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('href') || '')
  )
  return hrefs.map((href) => decodeURIComponent(href.replace('/asset/', '')))
}

export async function resultCount(page: Page): Promise<number> {
  await expect(page).toHaveTitle(/^\d+ results?\b.* - /)
  const match = (await page.title()).match(/^(\d+) results?/)
  return Number(match?.[1])
}
