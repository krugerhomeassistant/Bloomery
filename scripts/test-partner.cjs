// Run with scripts/test-language.sh and a disposable database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function test(browser, width) {
  const page = await browser.newPage({
    locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block',
    viewport: { width, height: 800 }, baseURL: 'http://127.0.0.1:38319',
  })
  page.setDefaultTimeout(6000)
  const api = page.request
  const day = new Date().toISOString().slice(0, 10)
  assert((await api.post('/api/auth/register', { data: {
    username: 'partner' + width, password: require('node:crypto').randomUUID(), lang: 'en',
  } })).ok())
  assert((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  assert((await api.put('/api/logs/' + day, { data: { flow: 'medium', tags: { symptoms: ['cramps'] } } })).ok())
  await page.goto('/calendar')
  const toggle = page.getByRole('checkbox', { name: 'Show cycle days' })
  await toggle.check()
  await page.reload()
  await toggle.waitFor()
  assert(await toggle.isChecked())
  await page.goto('/profile')
  await page.getByText('Create share link', { exact: true }).click()
  await page.getByText('Choose symptoms', { exact: true }).click()
  await page.getByRole('checkbox', { name: 'Cramps', exact: true }).check()
  await page.getByText('Save selection', { exact: true }).click()
  await page.getByText('Stop sharing symptoms', { exact: true }).waitFor()
  const { token } = await (await api.get('/api/tokens/share')).json()
  await page.goto('/share/' + token)
  await page.getByRole('combobox').selectOption('hu')
  const symptom = page.getByText('Görcsök', { exact: true })
  await symptom.waitFor()
  await page.reload()
  await symptom.waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('lang')), 'en')
  assert.equal((await (await api.get('/api/auth/me')).json()).lang, 'en')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await api.delete('/api/tokens/share')
  await page.reload()
  await page.getByText('Ez a link már nem aktív').waitFor()
  assert.equal(await symptom.count(), 0)
  await page.close()
  console.log('Partner link and cycle days passed', width)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [320, 412]) await test(browser, width)
  } finally {
    await browser.close()
  }
})().catch(err => {
  console.error(err.message.replace(/\/share\/[^?\s"']+/g, '/share/[redacted]'))
  process.exitCode = 1
})
