// Run through test-language.sh with synthetic accounts and a fresh database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const checkInfo = require('./check-info.cjs')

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
  if (lang === 'en') {
    await page.goto('/')
    await page.getByText(period, { exact: true }).waitFor()
    assert.equal(await page.locator('[aria-haspopup="dialog"]').count(), 0)
  }
  const day = new Date(Date.parse(today) - 19 * 86400000).toISOString().slice(0, 10)
  assert.ok((await api.post('/api/period/start', { data: { day } })).ok())

  const button = name => page.getByRole('button', { name, exact: true })
  for (const [width, height] of [[320, 640], [412, 740], [1280, 800]]) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' })
    await page.goto('/')
    await button(period).waitFor()
    await page.evaluate(() => document.fonts.ready)
    await checkInfo(page, page.locator('[aria-haspopup="dialog"]'))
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
  if (lang === 'en') {
    await page.setViewportSize({ width: 320, height: 640 })
    for (const length of [15, 90]) {
      assert.ok((await api.put('/api/profile', { data: { cycle_length: length } })).ok())
      await page.goto('/')
      await button('Cycle days').waitFor()
      await page.evaluate(() => { document.documentElement.style.fontSize = '125%' })
      await checkInfo(page, button('Cycle days'))
      const nav = await page.locator('nav').boundingBox()
      for (const name of [period, symptoms]) {
        const box = await button(name).boundingBox()
        assert.ok(box.y + box.height <= nav.y, name + ' at 125%')
      }
    }
    const method = value => api.put('/api/contraception', { data: { method: value } })
    assert.ok((await method('implant')).ok())
    await page.goto('/')
    await button('Cycle days').click()
    const dialog = page.getByRole('dialog')
    assert.doesNotMatch(await dialog.innerText(), /Ovulation|Fertile window/)
    await page.keyboard.press('Escape')
    assert.equal(await page.getByText('Ovulation', { exact: true }).count(), 0)
    assert.ok((await method('none')).ok())
    assert.ok((await api.put('/api/life-stage', { data: { mode: 'pregnancy', lmp: day } })).ok())
    await page.goto('/')
    await button('Pregnancy').click()
    assert.match(await dialog.innerText(), /40 weeks/)
    assert.equal(await button('Cycle days').count(), 0)
    assert.equal(await button(period).count(), 0)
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
