// Run against a disposable server with registration enabled.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function check(browser, lang) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319', hasTouch: true, viewport: { width: 320, height: 640 },
  })
  page.setDefaultTimeout(6000)
  const api = page.request
  const register = async username => {
    assert.ok((await api.post('/api/auth/register', {
      data: { username, display_name: 'Alex', password: 'synthetic-only', lang },
    })).ok())
    assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  }
  await register('check' + lang)
  const { today } = await (await api.get('/api/cycle/overview')).json()
  const date = new Date(today + 'T12:00:00')
  await page.clock.setFixedTime(date)
  const settings = page.locator('[data-check-settings]')
  const question = key => page.locator('[data-question=' + key + ']')
  const sheet = page.getByRole('dialog')
  const save = sheet.locator('.btn-primary')
  const configure = async mode => {
    await settings.tap()
    await sheet.locator('select').first().selectOption(mode)
    await save.tap()
    await sheet.waitFor({ state: 'hidden' })
  }
  const empty = async () => {
    await settings.waitFor()
    await page.locator('[data-question]').waitFor({ state: 'hidden' })
  }
  await page.goto('/')
  await empty()
  await configure('active')
  await question('energy').waitFor()
  await configure('paused')
  await empty()
  await configure('active')
  await question('energy').waitFor()
  await page.evaluate(() => window.scrollTo(0, 0))
  const nav = await page.locator('nav').boundingBox()
  const box = await page.locator('[data-action=energy]').boundingBox()
  assert.ok(box.y + box.height <= nav.y)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('[data-skip]').tap()
  await question('mood').waitFor()
  await page.reload()
  await question('mood').waitFor()
  await page.locator('[data-hide]').tap()
  await empty()
  await page.reload()
  await empty()
  assert.deepEqual((await (await api.get('/api/logs/' + today)).json()).tags, {})
  date.setDate(date.getDate() + 2)
  await page.clock.setFixedTime(date)
  await question('sleep').tap()
  await sheet.locator('input[name=hours]').fill('0')
  await sheet.locator('input[name=minutes]').fill('0')
  if (lang === 'de') {
    await page.route('**/api/logs/**', route => route.fulfill({ status: 503 }), { times: 1 })
    await save.tap()
    await sheet.getByRole('alert').waitFor()
  }
  await save.tap()
  await sheet.waitFor({ state: 'hidden' })
  await empty()
  await page.reload()
  await empty()
  if (lang === 'de') {
    assert.ok((await api.put('/api/auth/pin', { data: { password: 'synthetic-only', pin: '1234' } })).ok())
    await page.addInitScript(() => localStorage.removeItem('lastActive'))
    await page.reload()
    await page.getByRole('heading', { name: /PIN/ }).waitFor()
    await page.locator('[data-action=energy]').waitFor({ state: 'attached' })
    assert.equal(await settings.count(), 0)
    await api.post('/api/auth/logout')
    await register('othercheck')
    await page.reload()
    await empty()
    await settings.tap()
    assert.equal(await sheet.locator('select').first().inputValue(), 'off')
  }
  await page.close()
  console.log('Check-ins passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['de', 'en', 'af', 'da', 'nl', 'sv']) await check(browser, lang)
  } finally { await browser.close() }
})()
