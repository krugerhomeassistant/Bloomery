// Use a fresh registration-enabled test server, as in test-language.sh.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')

async function check(browser, lang) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319', serviceWorkers: 'block',
    viewport: { width: 320, height: 700 }, hasTouch: true,
  })
  page.setDefaultTimeout(5000)
  const strings = lang === 'en' ? '' : readFileSync('frontend/src/locales/' + lang + '.ts', 'utf8')
  const label = key => lang === 'en' ? key : strings.match(new RegExp('"' + key + '":\\s*"([^"]+)"'))[1]
  const api = page.request
  const path = '/api/tracking-preferences'
  const order = async () => (await (await api.get(path)).json()).categoryOrder
  assert.ok((await api.post('/api/auth/register', {
    data: { username: 'layout' + lang, password: 'synthetic-only', lang },
  })).ok())
  assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  const legacy = ['spotting', 'flow', 'custom']
  assert.ok((await api.put(path, { data: { categoryOrder: legacy } })).ok())
  const buttonByName = name => page.getByRole('button', { name, exact: true })
  const button = key => buttonByName(label(key))
  const edit = () => button('Customise tracking').tap()
  const rows = page.locator('[data-section]')
  const ids = () => rows.evaluateAll(nodes => nodes.map(n => n.dataset.section))
  const open = async () => {
    await page.goto('/calendar')
    await button('Log').tap()
    await button('Customise tracking').waitFor()
    await page.locator('textarea').waitFor()
  }
  await open()
  await page.locator('textarea').fill('Draft')
  await edit()
  await rows.first().waitFor()
  const original = await ids()
  assert.deepEqual(original.slice(0, 4), ['spotting', 'flow', 'ratings', 'custom'])
  assert.equal(original.at(-1), 'measurements')
  const list = page.locator('fieldset').filter({ has: rows.first() })
  assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth))
  const arrow = (direction, section) => page.getByRole('button', {
    name: label(direction) + ' ' + label(section), exact: true,
  })
  await arrow('Move up', 'Daily ratings').press('Enter')
  assert.equal((await ids())[1], 'ratings')
  await arrow('Move down', 'Daily ratings').tap()
  assert.deepEqual(await ids(), original)
  await arrow('Move up', 'Measurements').tap()
  assert.equal((await ids()).at(-2), 'measurements')
  await button('Cancel').tap()
  assert.deepEqual(await order(), legacy)
  assert.equal(await page.locator('textarea').inputValue(), 'Draft')
  await edit()
  await rows.first().waitFor()
  const cdp = await page.context().newCDPSession(page)
  const swipe = async (x, y, end, hold) => {
    const touch = (type, pos) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: pos }],
    })
    await touch('touchStart', y)
    for (let n = 1; n <= 10; n++) await touch('touchMove', y + (end - y) * n / 10)
    if (hold) await hold()
    await touch('touchEnd', end)
  }
  const grip = await rows.nth(2).locator('.touch-none').boundingBox()
  const top = await rows.first().boundingBox()
  await swipe(grip.x + 20, grip.y + 20, top.y + 35)
  assert.equal((await ids())[0], 'ratings')
  await swipe(150, 540, 300)
  assert.ok(await list.evaluate(el => el.scrollTop > 0))
  assert.equal((await ids())[0], 'ratings')
  await arrow('Move up', 'Measurements').tap()
  const sorted = await ids()
  await button('Save').tap()
  await page.locator('textarea').waitFor()
  assert.equal(await page.locator('textarea').inputValue(), 'Draft')
  assert.deepEqual(await order(), sorted)
  await page.locator('textarea').fill('')
  await open()
  const headings = await page.locator('h3').allTextContents()
  assert.equal(headings[0], label('Daily ratings'))
  await edit()
  await rows.first().waitFor()
  assert.deepEqual(await ids(), sorted)
  page.once('dialog', d => d.accept())
  await button('Reset to defaults').tap()
  await page.locator('textarea').waitFor()
  assert.deepEqual(await order(), [])
  await edit()
  await rows.first().waitFor()
  assert.deepEqual((await ids()).slice(0, 3), ['flow', 'ratings', 'spotting'])
  if (lang === 'en') {
    await button('Cancel').tap()
    await buttonByName('Energy · Energetic').tap()
    await page.getByRole('spinbutton', { name: 'Water (ml)' }).fill('250')
    const search = page.getByRole('searchbox')
    await search.fill('Energy')
    await edit()
    const last = rows.last().locator('.touch-none')
    await last.scrollIntoViewIfNeeded()
    await last.tap()
    assert.equal((await ids()).at(-1), 'measurements')
    const from = await last.boundingBox()
    const edge = (await button('Save').boundingBox()).y + 60
    await swipe(from.x + 20, from.y + 20, edge, () => page.waitForFunction(
      () => document.querySelector('[data-section]').closest('fieldset').scrollTop === 0,
      undefined, { timeout: 15000 },
    ))
    assert.equal((await ids())[0], 'measurements')
    await button('Save').tap()
    assert.equal(await search.inputValue(), 'Energy')
    assert.equal(await buttonByName('Energy · Energetic').getAttribute('aria-pressed'), 'true')
    await search.fill('')
    assert.equal(await page.locator('h3').first().innerText(), 'Measurements')
    assert.equal(await page.getByRole('spinbutton', { name: 'Water (ml)' }).inputValue(), '250')
  }
  await page.close()
  console.log('Layout passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['en', 'de', 'af', 'da', 'nl', 'sv']) await check(browser, lang)
  } finally { await browser.close() }
})()
