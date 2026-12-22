// Run through test-language.sh with synthetic accounts and a fresh database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const checkInfo = require('./check-info.cjs')

const labels = {
  en: 'Load earlier months', de: 'Frühere Monate laden', af: 'Laai vroeëre maande',
  da: 'Indlæs tidligere måneder', nl: 'Eerdere maanden laden', sv: 'Ladda tidigare månader',
}

async function check(browser, lang, width) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319', serviceWorkers: 'block',
    viewport: { width, height: 740 }, colorScheme: width === 320 ? 'dark' : 'light',
  })
  page.setDefaultTimeout(6000)
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'))
  const api = page.request
  assert.ok((await api.post('/api/auth/register', {
    data: { username: 'cal' + lang + width, password: 'synthetic-only', lang },
  })).ok())
  assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  const old = '2025-01-05'
  const logs = { [old]: 'heavy', '2025-10-10': 'light', '2026-12-01': 'medium' }
  for (const [day, flow] of Object.entries(logs)) {
    assert.ok((await api.put('/api/logs/' + day, { data: { flow, tags: {}, notes: 'Demo' } })).ok())
  }
  const ranges = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname === '/api/cycle/calendar') ranges.push([url.searchParams.get('start'), url.searchParams.get('end')])
  })
  const day = date => page.locator('[data-date="' + date + '"]')
  const months = page.locator('[data-month]')
  const button = name => page.getByRole('button', { name, exact: true })
  const load = button(labels[lang])
  await page.goto('/calendar')
  await load.waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await months.count(), 13)
  assert.deepEqual(ranges, [['2026-06-01', '2027-06-30']])
  const header = await page.locator('.sticky').boundingBox()
  assert.ok(Math.abs((await months.nth(6).boundingBox()).y - Math.max(96, header.height)) < 2)
  // August 2026 occupies six rows on a Monday-first calendar.
  const august = months.nth(2)
  await august.evaluate(el => el.scrollIntoView())
  const rows = await august.locator('[data-date]').evaluateAll(days => new Set(days.map(d => d.offsetTop)).size)
  assert.equal(rows, 6)
  await months.nth(6).evaluate(el => el.scrollIntoView())
  const legend = page.locator('.sticky [aria-haspopup="dialog"]')
  const details = page.locator('.fixed [aria-haspopup="dialog"]')
  if (lang === 'de') {
    await page.setViewportSize({ width: 320, height: 700 })
    const panel = await page.locator('.fixed .card').boundingBox()
    const row = (await day('2026-12-08').boundingBox()).y - (await day('2026-12-01').boundingBox()).y
    assert.ok(panel.height <= 100 && 198 - panel.height >= 2 * row)
  }
  await day('2026-12-03').click()
  await checkInfo(page, legend)
  await checkInfo(page, details)
  assert.equal(await day('2026-12-03').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() => { document.documentElement.style.fontSize = '125%' })
  await checkInfo(page, details)
  await page.evaluate(() => { document.documentElement.style.fontSize = '' })
  if (lang === 'en') {
    await button('Edit period').click()
    await day('2026-12-04').click()
    await day('2026-12-01').click()
    await checkInfo(page, legend)
  }
  const start = Date.now()
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.scrollTo(0, 0))
    if (i === 1) {
      await page.route('**/api/cycle/calendar?**', route => route.fulfill({ status: 503, json: {} }), { times: 1 })
      await load.click()
      await page.getByRole('alert').waitFor()
      assert.equal(await months.count(), 19)
      await page.getByRole('alert').locator('..').locator(':scope > button').click()
    } else {
      const top = (await months.first().boundingBox()).y
      await load.click()
      await months.nth(13 + i * 6).waitFor()
      assert.ok(Math.abs((await months.nth(6).boundingBox()).y - top) < 2)
    }
    await months.nth(13 + i * 6).waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  assert.deepEqual(ranges.slice(1), [
    ['2025-12-01', '2026-05-31'], ['2025-06-01', '2025-11-30'],
    ['2025-06-01', '2025-11-30'], ['2024-12-01', '2025-05-31'],
  ])
  const dates = await months.evaluateAll(nodes => nodes.map(n => n.dataset.month))
  assert.deepEqual(dates, Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2024, 11 + i, 1)).toISOString().slice(0, 10)))
  console.log('Calendar history', lang, width, Date.now() - start, 'ms including retry')
  if (lang === 'en') {
    for (const date of [old, '2025-10-10', '2026-12-04']) assert.equal(await day(date).getAttribute('aria-pressed'), 'true')
    assert.equal(await day('2026-12-01').getAttribute('aria-pressed'), 'false')
    const [save] = await Promise.all([
      page.waitForRequest(req => req.method() === 'PUT' && req.url().includes('/api/period')),
      button('Save').click(),
    ])
    assert.deepEqual(save.postDataJSON(), { add: ['2026-12-04'], remove: ['2026-12-01'] })
    await button('Edit period').waitFor()
    for (const date of [old, '2025-10-10']) {
      const log = await (await api.get('/api/logs/' + date)).json()
      assert.equal(log.flow, logs[date])
      assert.equal(log.notes, 'Demo')
    }
    assert.equal(await day('2026-12-03').getAttribute('aria-pressed'), 'true')
    await day(old).evaluate(el => el.scrollIntoView({ block: 'center' }))
    await day(old).click()
    await Promise.all([page.waitForRequest(req => req.url().endsWith('/api/logs/' + old)), button('Log').click()])
    await page.getByRole('dialog').waitFor()
    assert.equal(await page.locator('textarea').inputValue(), 'Demo')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  } else assert.equal(await day('2026-12-03').getAttribute('aria-pressed'), 'true')
  // Compare every cell with the backend, including reloaded pages and row breaks.
  const actual = await page.locator('[data-date]').evaluateAll(cells => cells.map(cell => {
    const band = cell.querySelector('[data-phase]')
    return [cell.dataset.date, band?.dataset.phase ?? null,
      band && getComputedStyle(band).borderTopLeftRadius !== '0px',
      band && getComputedStyle(band).borderTopRightRadius !== '0px']
  }))
  const expected = []
  for (const [from, to] of [['2024-12-01', '2025-11-30'], ['2025-12-01', '2027-06-30']]) {
    const result = await api.get('/api/cycle/calendar?today=2026-12-21&start=' + from + '&end=' + to)
    expected.push(...await result.json())
  }
  assert.deepEqual(actual, expected.map(({ date, phase }, i) => [
    date, phase, phase && phase !== expected[i - 1]?.phase, phase && phase !== expected[i + 1]?.phase,
  ]))
  assert.deepEqual(new Set(expected.map(d => d.phase)), new Set([null, 'menstrual', 'follicular', 'fertile', 'ovulation', 'luteal']))
  assert.ok(expected.some((d, i) => d.kind === 'predicted_period' && expected[i - 1]?.phase === 'luteal'))
  assert.ok(expected.some((d, i) => d.phase && d.date.endsWith('-01') && expected[i - 1]?.phase === d.phase))
  await page.close()
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of Object.keys(labels)) await check(browser, lang, 320)
    await check(browser, 'en', 412)
  } finally { await browser.close() }
})()
