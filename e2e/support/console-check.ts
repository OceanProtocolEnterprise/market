import type { Page } from '@playwright/test'

const RESOURCE_ERROR = /^Failed to load resource:.*\b(?:429|5\d\d)\b/
const CREDENTIAL = /\bBearer\s+\S+|\beyJ[\w-]+\.[\w-]+\.[\w-]+/gi

export function attachConsoleCheck(page: Page) {
  const found: string[] = []
  const record = (text: string) =>
    found.push(text.replace(CREDENTIAL, '[redacted]'))

  page.on('pageerror', (error) => record(`page error: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const source = URL.parse(message.location().url)
    const app = URL.parse(page.url())
    if (
      source &&
      app &&
      source.origin !== app.origin &&
      RESOURCE_ERROR.test(message.text())
    )
      return
    record(`console.error: ${message.text()}`)
  })

  return {
    problems: () => [...found],
    assertClean() {
      if (found.length) throw new Error(found.join('\n'))
    }
  }
}

export type ConsoleCheck = ReturnType<typeof attachConsoleCheck>
