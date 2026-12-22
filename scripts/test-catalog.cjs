// Run through test-language.sh with synthetic accounts and a fresh database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function run(browser, width, lang, log, apply) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319',
    viewport: { width, height: 820 }, serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  page.setDefaultTimeout(5000)
  const api = page.request
  const account = await api.post('/api/auth/register', {
    data: { username: 'catalog' + lang + width, password: 'synthetic-only', lang },
  })
  assert.ok(account.ok())
  assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  const { categories, flow } = await (await api.get('/api/catalog?lang=' + lang)).json()
  const label = (cat, id) => categories.find(c => c.id === cat).items.find(i => i.id === id).label
  const veryHeavy = flow.find(i => i.id === 'very_heavy').label
  const dialog = page.getByRole('dialog')
  const search = dialog.locator('input').first()
  const button = name => page.getByRole('button', { name, exact: true })
  async function find(cat, id) {
    const text = label(cat, id)
    await search.fill(text)
    const item = dialog.getByText(text, { exact: true }).first()
    await item.waitFor()
    assert.ok(await item.evaluate(el => el.scrollWidth <= el.clientWidth + 1), text)
    return item.locator('xpath=ancestor::button[1]')
  }
  const choose = async (cat, id) => (await find(cat, id)).click()
  const selected = async (cat, id) => (await find(cat, id)).getAttribute('aria-pressed')
  await page.goto('/calendar')
  await button(log).click()
  await dialog.getByText(veryHeavy, { exact: true }).click()
  await choose('symptoms', 'backache')
  await choose('symptoms', 'fatigue')
  await choose('symptoms', 'pms')
  await choose('symptoms', 'pain_free')
  assert.equal(await selected('symptoms', 'backache'), 'false')
  await choose('symptoms', 'migraine_aura')
  assert.equal(await selected('symptoms', 'pain_free'), 'false')
  await choose('mood', 'grateful')
  await choose('mood', 'sensitive')
  await choose('mind', 'focused')
  await choose('mind', 'motivated')
  await choose('mind', 'unfocused')
  assert.equal(await selected('mind', 'focused'), 'false')
  await choose('period_products', 'pad')
  await choose('period_products', 'cup')
  await choose('activity', 'pilates')
  await choose('activity', 'none')
  assert.equal(await selected('activity', 'pilates'), 'false')
  await choose('activity', 'strength_training')
  assert.equal(await selected('activity', 'none'), 'false')
  await search.fill('')
  await button(apply).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.reload()
  await button(log).click()
  assert.equal(await button(veryHeavy).getAttribute('aria-pressed'), 'true')
  for (const id of ['migraine_aura', 'fatigue', 'pms']) {
    assert.equal(await selected('symptoms', id), 'true')
  }
  assert.equal(await selected('mood', 'grateful'), 'true')
  assert.equal(await selected('mood', 'sensitive'), 'true')
  assert.equal(await selected('mind', 'motivated'), 'true')
  assert.equal(await selected('mind', 'unfocused'), 'true')
  assert.equal(await selected('period_products', 'pad'), 'true')
  assert.equal(await selected('period_products', 'cup'), 'true')
  assert.equal(await selected('activity', 'strength_training'), 'true')
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Catalog passed', width, lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [320, 1280]) {
      await run(browser, width, 'en', 'Log', 'Apply')
      await run(browser, width, 'de', 'Eintragen', 'Übernehmen')
      await run(browser, width, 'da', 'Registrer', 'Anvend')
      await run(browser, width, 'af', 'Teken aan', 'Pas toe')
      await run(browser, width, 'nl', 'Noteer', 'Toepassen')
      await run(browser, width, 'sv', 'Logga', 'Använd')
    }
  } finally {
    await browser.close()
  }
})().catch(err => {
  console.error(err)
  process.exitCode = 1
})
