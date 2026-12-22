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
  await button(veryHeavy).click()
  const hours = dialog.locator('[name=sleep-hours]')
  const minutes = dialog.locator('[name=sleep-minutes]')
  assert.equal(await hours.inputValue(), '')
  assert.equal(await minutes.inputValue(), '')
  await hours.fill('7')
  await minutes.fill('60')
  await button(apply).click()
  await dialog.getByRole('alert').waitFor()
  await minutes.fill('35')
  await choose('sleep', 'woke_tired')
  await choose('sleep', 'woke_rested')
  assert.equal(await selected('sleep', 'woke_tired'), 'false')
  await choose('sleep', 'restless_sleep')
  await choose('sleep', 'vivid_dreams')
  await choose('symptoms', 'acne')
  await choose('symptoms', 'swollen_breasts')
  await choose('skin', 'dry_skin')
  await choose('skin', 'normal_skin')
  assert.equal(await selected('symptoms', 'acne'), 'false')
  assert.equal(await selected('skin', 'dry_skin'), 'false')
  assert.equal(await selected('symptoms', 'swollen_breasts'), 'true')
  await choose('symptoms', 'acne')
  assert.equal(await selected('skin', 'normal_skin'), 'false')
  await choose('breasts', 'no_breast_symptoms')
  assert.equal(await selected('symptoms', 'swollen_breasts'), 'false')
  await choose('breasts', 'nipple_discharge')
  await choose('hair', 'hair_loss')
  await choose('bladder', 'urinary_urgency')
  await choose('bladder', 'burning_urination')
  await choose('bladder', 'urine_leakage')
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
  for (const [cat, id] of [
    ['symptoms', 'acne'], ['breasts', 'nipple_discharge'], ['hair', 'hair_loss'],
    ['bladder', 'urinary_urgency'], ['bladder', 'burning_urination'], ['bladder', 'urine_leakage'],
  ]) assert.equal(await selected(cat, id), 'true')
  await search.fill('')
  assert.equal(await hours.inputValue(), '7')
  assert.equal(await minutes.inputValue(), '35')
  for (const id of ['woke_rested', 'restless_sleep', 'vivid_dreams']) {
    assert.equal(await selected('sleep', id), 'true')
  }
  await search.fill('')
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
