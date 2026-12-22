// Run only with scripts/test-tracking.sh against a fresh synthetic database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const width of [320, 1280]) {
      const page = await browser.newPage({
        baseURL: 'http://127.0.0.1:38317',
        viewport: { width, height: 800 },
        colorScheme: width === 320 ? 'dark' : 'light',
        serviceWorkers: 'block',
      })
      page.setDefaultTimeout(3500)
      page.on('pageerror', console.error)
      const api = page.request
      assert.ok(
        (await api.post('/api/auth/register', { data: { username: 'tester' + width, password: 'testing123' } })).ok(),
      )
      await api.put('/api/profile', { data: { onboarded: true } })
      await page.goto('/calendar')
      const btn = (name) => page.getByRole('button', { name, exact: true }).first()
      const click = async (name) => btn(name).click()
      await click('Log')
      const label = (s) => page.getByText(s, { exact: true }).first()
      await label('Present').click()
      await label('Brown').click()
      await page.getByText('Heavy', { exact: true }).last().click()
      await click('Apply')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await page.getByRole('img', { name: 'Intermenstrual bleeding' }).first().waitFor()
      await click('Log')
      await label('Brown').waitFor()
      const data = await (await api.get('/api/export')).json()
      assert.deepEqual(data.logs[0].tags.spotting, ['brown', 'heavy'])
      await click('Manage tags')
      await page.getByLabel('Tag name').fill('Tea')
      await click('Create tag')
      await btn('Archive').waitFor()
      await click('Done')
      await label('Tea').click()
      await click('Apply')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await click('Log')
      await label('Tea').waitFor()
      const data2 = await (await api.get('/api/export')).json()
      assert.deepEqual(data2.logs[0].tags.custom, [data2.custom_tags[0].id])
      await click('Customise tracking')
      await label('My tags').click()
      await click('Favourite Tea')
      await click('Show category My tags')
      await click('Move up My tags')
      await click('Save')
      await label('Favourites').waitFor()
      await click('Apply')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await click('Log')
      await label('Favourites').waitFor()
      assert.equal(await label('My tags').count(), 1)
      assert.equal((await (await api.get('/api/tracking-preferences')).json()).categoryOrder[1], 'custom')
      assert.ok(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await label('Cramps').click()
      await click('Previous week')
      await click('Cancel')
      assert.equal(await btn('Cramps').getAttribute('aria-pressed'), 'true')
      await click('Previous week')
      await click('Save')
      await label('Favourites').waitFor()
      await page.getByRole('searchbox').fill('Tea')
      await label('Tea').click()
      await click('Close')
      await click('Discard')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      const logs = (await (await api.get('/api/export')).json()).logs
      assert.equal(logs.length, 1)
      assert.deepEqual(logs[0].tags.symptoms, ['cramps'])
      await click('Log')
      await label('Cramps').waitFor()
      await page.locator('textarea').fill('keep draft')
      await page.route('**/api/logs/**', (route) => route.fulfill({ status: 503, json: { detail: 'Mock outage' } }), {
        times: 1,
      })
      await click('Apply')
      await label('Mock outage').waitFor()
      assert.equal(await page.locator('textarea').inputValue(), 'keep draft')
      await click('Apply')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await click('Log')
      await label('Cramps').waitFor()
      assert.equal(await page.locator('textarea').inputValue(), 'keep draft')
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })

      console.log('passed', width)
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
