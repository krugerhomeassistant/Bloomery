// Run through scripts/test-language.sh with a fresh test database.
const languages = require('../backend/app/locales/languages.json')
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function run(browser, width) {
  const page = await browser.newPage({
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    serviceWorkers: 'block',
    viewport: { width, height: 820 },
    baseURL: 'http://127.0.0.1:38319',
  })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const check = async (lang) => {
    await page.locator('html[lang="' + lang + '"][dir="' + languages[lang].direction + '"]').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert.ok(overflow <= 0, page.url() + ' overflowed by ' + overflow + 'px')
  }
  await page.goto('/')
  const language = page.getByRole('combobox')
  await language.waitFor()
  await check('de')
  await language.selectOption('en')
  await page.getByPlaceholder('Username').waitFor()
  await check('en')
  await language.selectOption('de')
  await page.getByPlaceholder('Dein Name').fill('Alex')
  await page.getByPlaceholder('Benutzername').fill('test' + width)
  await page.locator('[type=password]').fill('synthetic-only')
  await page.getByRole('button', { name: 'Registrieren', exact: true }).click()
  await page.getByText(/Womit soll Bloomery/).waitFor()
  assert.equal((await (await page.request.get('/api/auth/me')).json()).lang, 'de')
  await page.request.put('/api/profile', { data: { onboarded: true } })
  const year = new Date().getFullYear() - 1
  await page.request.put('/api/logs/' + year + '-03-05', { data: { flow: 'medium', tags: { symptoms: ['cramps'] } } })
  await page.goto('/calendar')
  await page.getByRole('button', { name: 'Eintragen', exact: true }).click()
  await page.getByText('Krämpfe', { exact: true }).first().waitFor()
  await check('de')
  await page.keyboard.press('Escape')
  await page.goto('/profile')
  // Check all registered languages and return to German for the printable report.
  for (const code of [...Object.keys(languages).filter(k => k !== 'de'), 'de']) {
    const label = languages[code].name
    const picker = page.locator('select[data-language-picker]')
    await picker.selectOption(code)
    await check(code)
    await page.waitForFunction(lang => localStorage.getItem('lang') === lang, code)
    await page.reload()
    await page.waitForFunction(code => document.querySelector('select[data-language-picker]')?.value === code, code)
    assert.equal(await picker.locator('option:checked').innerText(), label)
    assert.equal((await (await page.request.get('/api/auth/me')).json()).lang, code)
    await check(code)
    if (code === 'nl' || code === 'sv') {
      const [title, date, cycleLength] = code === 'nl'
        ? ['Overzicht menstruatiecyclus', '5 mrt ' + year, 'Cycluslengte']
        : ['Sammanfattning av menscykel', '5 mars ' + year, 'Cykellängd']
      await page.goto('/report')
      const heading = page.getByRole('heading', { name: title, exact: true })
      await heading.waitFor()
      await page.locator('select').first().selectOption('24')
      await page.getByText(date, { exact: true }).first().waitFor()
      const label = page.getByText(cycleLength, { exact: true }).first()
      await label.waitFor()
      await check(code)
      // The app stays narrow even on desktop. Keep the summary label on one line.
      assert.ok(await label.evaluate(el => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight))))
      await page.emulateMedia({ media: 'print' })
      assert.ok(await heading.isVisible())
      await check(code)
      await page.emulateMedia({ media: 'screen' })
      await page.goto('/profile')
    }
    if (code === 'da') {
      for (const days of [84, 56, 28, 4]) {
        const date = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
        const tags = { symptoms: ['cramps'] }
        if (days === 28) tags.ovulation_test = ['positive']
        const response = await page.request.put('/api/logs/' + date, { data: { flow: 'medium', tags } })
        assert.ok(response.ok())
      }
      await page.goto('/calendar')
      await page.getByRole('button', { name: 'Registrer', exact: true }).waitFor()
      const weekdays = page.locator('.grid-cols-7').first().locator(':scope > div')
      await page.locator('.fixed [aria-haspopup="dialog"]').click()
      const details = page.getByRole('dialog')
      await details.getByText(/sandsynlighed for graviditet/).waitFor()
      await page.keyboard.press('Escape')
      await details.waitFor({ state: 'hidden' })
      await check('da')
      assert.deepEqual(await weekdays.allTextContents(), ['M', 'T', 'O', 'T', 'F', 'L', 'S'])
      await page.getByRole('button', { name: 'Registrer', exact: true }).click()
      await page.getByText('Kramper', { exact: true }).first().waitFor()
      await page.getByText('Kraftig', { exact: true }).first().waitFor()
      await check('da')
      await page.getByText('Forekommer', { exact: true }).click()
      await page.getByText('Brun', { exact: true }).click()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Forkast' }).click()
      await page.goto('/report')
      await page.getByText('Oversigt over menstruationscyklus').waitFor()
      await check('da')
      await page.getByText('regelmæssig', { exact: true }).waitFor()
      await page.getByText(/Ægløsningstest · Test: positiv/).waitFor()
      assert.doesNotMatch(await page.locator('main').innerText(), /\b(regular|cycles)\b/i)
      await page.emulateMedia({ media: 'print' })
      await check('da')
      assert.equal(await page.getByRole('heading', { name: 'Oversigt over menstruationscyklus' }).isVisible(), true)
      await page.emulateMedia({ media: 'screen' })
      await page.locator('select').first().selectOption('24')
      await page.getByText('5. mar. ' + year, { exact: true }).first().waitFor()
      await page.goto('/profile')
    }
  }
  await page.goto('/report')
  await page.getByText('Zusammenfassung des Menstruationszyklus').waitFor()
  await page.locator('select').first().selectOption('24')
  await page
    .getByText('5. März ' + year, { exact: true })
    .first()
    .waitFor()
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Language checks passed', width)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const width of [320, 1280]) await run(browser, width)
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
