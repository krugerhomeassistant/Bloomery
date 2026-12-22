// Run against a disposable server with registration enabled.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function check(browser, lang) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319', hasTouch: true, viewport: { width: 320, height: 640 },
  })
  page.setDefaultTimeout(6000)
  const api = page.request
  const username = 'notify' + lang
  assert.ok((await api.post('/api/auth/register', {
    data: { username, display_name: 'Alex', password: 'synthetic-only', lang },
  })).ok())
  assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  const { today } = await (await api.get('/api/cycle/overview')).json()

  // Deep-link without PIN opens the daily log directly without auto-saving
  await page.goto(`/?log=${today}`)
  const logSheet = page.getByRole('dialog')
  await logSheet.waitFor()
  assert.equal(new URL(page.url()).searchParams.get('log'), null)
  const emptyLog = await (await api.get(`/api/logs/${today}`)).json()
  assert.equal(emptyLog.flow, null)
  assert.deepEqual(emptyLog.tags, {})
  assert.equal(emptyLog.notes, '')

  // Close log dialog and open Profile -> Notifications
  await page.goto('/profile')
  await page.locator('button').filter({ has: page.locator('svg.lucide-bell') }).click()
  const sheet = page.getByRole('dialog')
  await sheet.waitFor()

  // Default state: daily_log off, discreet off, status card visible, no horizontal overflow
  const checkboxes = sheet.locator('input[type=checkbox]')
  await checkboxes.first().waitFor()
  const count = await checkboxes.count()
  assert.ok(count >= 8)
  const dailyLogCb = checkboxes.last()
  assert.equal(await dailyLogCb.isChecked(), false)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // Enable discreet mode and verify preview appears
  await checkboxes.nth(1).check()
  await sheet.getByText('Bloomery', { exact: true }).waitFor()

  // Enable daily_log reminder, set custom time, verify Reset button appears
  await dailyLogCb.check()
  const timeInputs = sheet.locator('input[type=time]')
  assert.equal(await timeInputs.count(), 2)
  await timeInputs.nth(1).fill('20:30')
  await sheet.locator('button', { hasText: /Reset|Zurück|Herstel|Nulstil|Opnieuw instellen|Återställ/i }).waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // Save and reload; verify persistence
  await sheet.locator('.btn-primary').click()
  await sheet.waitFor({ state: 'hidden' })
  await page.reload()
  const saved = await (await api.get('/api/notifications')).json()
  assert.equal(saved.discreet, true)
  assert.ok(saved.kinds.includes('daily_log'))
  assert.equal(saved.times.daily_log, '20:30')

  // Desktop + dark mode layout check
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await page.locator('button').filter({ has: page.locator('svg.lucide-bell') }).click()
  await sheet.waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

  // Deep-link with PIN lock (tested in German): shows PIN first, opens log only after unlock
  if (lang === 'de') {
    assert.ok((await api.put('/api/auth/pin', { data: { password: 'synthetic-only', pin: '1234' } })).ok())
    await page.addInitScript(() => localStorage.removeItem('lastActive'))
    await page.goto(`/?log=${today}`)
    await page.getByRole('heading', { name: /PIN/ }).waitFor()
    assert.equal(await page.getByRole('dialog').count(), 0)
    for (const digit of '1234') {
      await page.getByRole('button', { name: digit, exact: true }).click()
    }
    await page.getByRole('dialog').waitFor()
    const stillEmpty = await (await api.get(`/api/logs/${today}`)).json()
    assert.equal(stillEmpty.flow, null)
    assert.deepEqual(stillEmpty.tags, {})
  }

  await page.close()
  console.log('Notifications passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['de', 'en', 'af', 'da', 'nl', 'sv']) await check(browser, lang)
  } finally {
    await browser.close()
  }
})()
