// Run through test-language.sh with synthetic accounts and a fresh database.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function check(browser, lang) {
  const page = await browser.newPage({
    locale: lang, baseURL: 'http://127.0.0.1:38319', serviceWorkers: 'block', hasTouch: true,
    viewport: { width: 320, height: 700 }, colorScheme: lang === 'de' ? 'light' : 'dark',
  })
  page.setDefaultTimeout(6000)
  const api = page.request
  const credentials = { username: 'demo' + lang, password: 'synthetic-only' }
  const created = await api.post('/api/auth/register', { data: { ...credentials, lang, display_name: 'Alex' } })
  assert.ok(created.ok())
  const original = await (await api.put('/api/profile', { data: { onboarded: true } })).json()
  const writes = []
  page.on('request', req => {
    if (req.method() !== 'GET') writes.push(new URL(req.url()).pathname)
  })
  await page.goto('/profile')
  const card = page.locator('main section').first()
  const edit = card.locator('button:not([aria-haspopup])').first()
  const input = card.getByRole('textbox')
  const submit = card.locator('[type="submit"]')
  const name = card.locator('bdi')
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await edit.tap()
  assert.equal(await input.inputValue(), 'Alex')
  assert.match(await card.locator('#name-visibility').innerText(), /PIN/)
  for (const invalid of ['', '   ', 'x'.repeat(51)]) {
    await input.fill(invalid)
    assert.ok(await submit.isDisabled())
    assert.match(await card.getByRole('status').innerText(), /50/)
  }
  await fits()
  await input.fill('Test')
  await card.locator('form [type="button"]').tap()
  assert.equal(await name.textContent(), 'Alex')
  assert.deepEqual(writes, [])
  await edit.tap()
  assert.equal(await input.inputValue(), 'Alex')
  const next = lang === 'en' ? 'A'.repeat(50) : 'Zoë 🌷'
  await input.fill('  ' + next + '  ')
  if (lang === 'de') {
    await page.route('**/api/profile', route => route.fulfill({ status: 503, json: { detail: 'Offline' } }), { times: 1 })
    await submit.tap()
    await card.getByText('Offline').waitFor()
    assert.equal(await input.inputValue(), '  ' + next + '  ')
  }
  const [request] = await Promise.all([
    page.waitForRequest(req => req.method() === 'PUT' && new URL(req.url()).pathname === '/api/profile'),
    submit.tap(),
  ])
  assert.deepEqual(request.postDataJSON(), { display_name: next })
  await input.waitFor({ state: 'hidden' })
  assert.equal(await name.textContent(), next)
  assert.ok(writes.every(path => path === '/api/profile'))
  assert.deepEqual(await (await api.get('/api/auth/me')).json(), { ...original, display_name: next })
  await fits()
  await page.locator('nav a[href="/"]').tap()
  assert.equal(await page.locator('h1 bdi').textContent(), next)
  await fits()

  await api.post('/api/auth/logout')
  await page.goto('/')
  await page.locator('form [type="button"]').tap()
  await page.locator('input[autocomplete="username"]').fill(credentials.username)
  await page.locator('input[autocomplete="current-password"]').fill(credentials.password)
  await page.locator('form button:not([type="button"])').tap()
  assert.equal(await page.locator('h1 bdi').textContent(), next)
  await page.locator('nav a[href="/profile"]').tap()
  assert.equal(await name.textContent(), next)
  assert.ok((await api.put('/api/auth/pin', { data: { password: credentials.password, pin: '1234' } })).ok())
  await page.addInitScript(() => localStorage.removeItem('lastActive'))
  await page.reload()
  assert.equal(await page.locator('h1 bdi').textContent({ timeout: 5000 }), next)
  await fits()
  await page.close()
  console.log('Display name passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['en', 'de', 'af', 'da', 'nl', 'sv']) await check(browser, lang)
  } finally { await browser.close() }
})()
