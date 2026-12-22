// Built PWA and disposable database via test-language.sh.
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
  await register('quick' + lang)
  const { today } = await (await api.get('/api/cycle/overview')).json()
  const path = '/api/logs/' + today
  const read = async () => (await api.get(path)).json()
  const row = page.locator('[role=group]:has([data-action])')
  const action = key => page.locator('[data-action=' + key + ']')
  const sheet = page.getByRole('dialog')
  const value = id => sheet.locator('[data-value="' + id + '"]')
  const save = sheet.locator('.btn-primary')
  const submit = async () => {
    await save.tap()
    await sheet.waitFor({ state: 'hidden' })
  }
  await page.goto('/')
  await action('energy').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const nav = await page.locator('nav').boundingBox()
  for (const button of await row.locator('button').all()) {
    const box = await button.boundingBox()
    assert.ok(box.height >= 44 && box.y + box.height <= nav.y && box.x >= 0 && box.x + box.width <= 320, JSON.stringify(box))
  }
  assert.equal(await page.evaluate(() => scrollY), 0)
  await action('energy').tap()
  await value('0').tap()
  let writes = 0
  page.on('request', r => { if (r.method() === 'PATCH') writes++ })
  await save.evaluate(el => { el.click(); el.click() })
  await sheet.waitFor({ state: 'hidden' })
  assert.equal(writes, 1)
  await page.reload()
  await action('energy').tap()
  await value('0').waitFor()
  assert.equal(await value('0').getAttribute('aria-pressed'), 'true')
  await value('3').tap()
  assert.deepEqual((await read()).tags.energy, ['0'])
  await submit()
  await action('mood').tap()
  await value('calm').tap()
  await submit()
  await action('sleep').tap()
  await sheet.locator('[name=hours]').fill('7')
  await sheet.locator('[name=minutes]').fill('30')
  await value('woke_tired').tap()
  await value('woke_rested').tap()
  assert.ok(await save.isDisabled())
  await value('woke_tired').tap()
  await submit()
  const saved = await read()
  assert.equal(saved.sleep_hours, 7.5)
  assert.deepEqual(saved.tags, { energy: ['3'], mood: ['calm'], sleep: ['woke_rested'] })
  await row.locator('button').last().tap()
  await sheet.locator('.card').first().locator('button').last().tap()
  await sheet.locator('.card input').last().uncheck()
  await submit()
  await page.reload()
  await action('energy').waitFor()
  assert.deepEqual(await row.locator('[data-action]').evaluateAll(els => els.map(el => el.dataset.action)), ['mood', 'energy'])
  if (lang === 'de') {
    await action('energy').tap()
    await value('1').tap()
    assert.ok((await api.put(path, { data: { ...saved, notes: 'parallel' } })).ok())
    await save.tap()
    await sheet.getByRole('alert').waitFor()
    assert.equal((await read()).notes, 'parallel')
    await page.keyboard.press('Escape')
    await action('energy').tap()
    await value('2').tap()
    await page.route('**/api/logs/**', route => route.fulfill({ status: 503 }), { times: 1 })
    await save.tap()
    await sheet.getByRole('alert').waitFor()
    assert.deepEqual((await read()).tags.energy, ['3'])
    await submit()
    assert.deepEqual((await read()).tags.energy, ['2'])
    await row.locator('button').last().tap()
    await sheet.locator('input').first().uncheck()
    await submit()
    await page.reload()
    await page.getByRole('button', { name: 'Schnellaktionen', exact: true }).waitFor()
    assert.equal(await page.locator('[data-action]').count(), 0)
    await register('secondquick')
    await page.reload()
    await action('sleep').waitFor()
    assert.deepEqual((await read()).tags, {})
  }
  await page.close()
  console.log('Quick actions passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['de', 'en', 'af', 'da', 'nl', 'sv']) await check(browser, lang)
  } finally { await browser.close() }
})()
