// Run through test-language.sh with synthetic accounts and a fresh database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

const actions = {
  de: ['Symptome eintragen', 'Periode eintragen'],
  en: ['Log your symptoms', 'Log period'],
  af: ['Hoe voel jy vandag?', 'Maandstonde het begin'],
  da: ['Registrer dine symptomer', 'Registrer menstruation'],
  nl: ['Noteer je symptomen', 'Menstruatie noteren'],
  sv: ['Logga dina symptom', 'Logga mens'],
}

async function checkToday(browser, lang, [symptoms, period]) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319', serviceWorkers: 'block',
  })
  page.setDefaultTimeout(5000)
  const api = page.request
  assert.ok((await api.post('/api/auth/register', {
    data: { username: 'today' + lang, password: 'synthetic-only', lang },
  })).ok())
  assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  const { today } = await (await api.get('/api/cycle/overview')).json()
  const day = new Date(Date.parse(today) - 19 * 86400000).toISOString().slice(0, 10)
  assert.ok((await api.post('/api/period/start', { data: { day } })).ok())

  const button = name => page.getByRole('button', { name, exact: true })
  for (const [width, height] of [[320, 640], [412, 740], [1280, 800]]) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' })
    await page.goto('/')
    await button(period).waitFor()
    await page.evaluate(() => document.fonts.ready)
    const nav = await page.locator('nav').boundingBox()
    for (const name of [period, symptoms]) {
      const box = await button(name).boundingBox()
      assert.ok(box.height >= 44 && box.y >= 0 && box.y + box.height <= nav.y, name + ' at ' + width)
      assert.ok(await button(name).evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight))
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await Promise.all([
      page.waitForRequest(req => new URL(req.url()).pathname === '/api/logs/' + today),
      button(symptoms).click(),
    ])
    await page.getByRole('dialog').waitFor()
    await page.goto('/')
    await button(period).click()
    await page.getByRole('dialog').waitFor()
  }
  await page.close()
  console.log('Today passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const [lang, labels] of Object.entries(actions)) await checkToday(browser, lang, labels)
  } finally {
    await browser.close()
  }
})()
