import { test as base, expect } from '@playwright/test'
import { attachConsoleCheck, type ConsoleCheck } from '../support/console-check'

export const test = base.extend<{ consoleCheck: ConsoleCheck }>({
  consoleCheck: [
    async ({ page }, use) => {
      const check = attachConsoleCheck(page)
      await use(check)
      check.assertClean()
    },
    { auto: true }
  ]
})

export { expect }
