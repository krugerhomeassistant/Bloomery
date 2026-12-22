// Run through test-language.sh with synthetic profiles and the built PWA.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function check(browser, lang) {
  const context = await browser.newContext({
    locale: lang, baseURL: 'http://127.0.0.1:38319', hasTouch: true,
    viewport: { width: 320, height: 700 }, colorScheme: lang === 'de' ? 'light' : 'dark',
  })
  context.setDefaultTimeout(6000)
  const api = context.request
  const credentials = { username: 'pic' + lang, password: 'synthetic-only' }
  const register = async username => {
    const response = await api.post('/api/auth/register', { data: { ...credentials, username, display_name: 'Alex', lang } })
    assert.ok(response.ok())
    assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  }
  await register(credentials.username)
  let page = await context.newPage()
  const path = '/api/profile/picture'
  const uploads = []
  context.on('request', req => {
    if (new URL(req.url()).pathname === path && req.method() === 'PUT') uploads.push(req.postDataBuffer())
  })
  const avatar = () => page.locator('main section button[aria-haspopup="dialog"]').first()
  const modal = () => page.getByRole('dialog')
  const file = () => modal().locator('input[type=file]')
  const actions = () => modal().locator('fieldset button')
  const pixel = canvas => canvas.evaluate(el => [...el.getContext('2d').getImageData(96, 96, 1, 1).data])
  const open = async () => {
    await avatar().tap()
    await file().waitFor({ state: 'attached' })
    await modal().evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)).then(() => true))
    assert.ok(await modal().evaluate(el => el.scrollWidth <= el.clientWidth))
  }
  const select = async (name, mimeType, buffer) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), actions().first().tap()])
    await chooser.setFiles({ name, mimeType, buffer })
  }
  const save = async () => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname === path),
      actions().nth(1).tap(),
    ])
    assert.equal(response.status(), 204)
    await modal().waitFor({ state: 'hidden' })
  }
  const make = async (type, color) => {
    const data = await page.evaluate(([type, color]) => {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 240
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = color
      ctx.fillRect(120, 0, 240, 240)
      return canvas.toDataURL(type).split(',')[1]
    }, [type, color])
    return Buffer.from(data, 'base64')
  }
  await page.goto('/profile')
  await open()
  assert.equal(await avatar().textContent(), 'A')
  await select('invalid.png', 'image/png', Buffer.from('not an image'))
  await modal().getByRole('alert').waitFor()
  await select('large.jpg', 'image/jpeg', Buffer.alloc(10 * 1024 * 1024 + 1))
  await modal().getByText(/10 MiB/).filter({ hasNotText: /JPEG/ }).waitFor()
  const red = await make('image/png', '#c03040')
  await select('test.png', 'image/png', red)
  const preview = modal().locator('canvas')
  await preview.waitFor()
  assert.deepEqual(await pixel(preview), [192, 48, 64, 255])
  await actions().last().tap()
  await modal().waitFor({ state: 'hidden' })
  assert.equal(uploads.length, 0)
  await open()
  await select('test.png', 'image/png', red)
  await modal().locator('canvas').waitFor()
  await save()
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].length, 192 * 192 * 4)
  assert.ok(uploads[0].every((v, i) => v === [192, 48, 64, 255][i % 4]))
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.close()
  page = await context.newPage()
  await page.goto('/profile')
  assert.deepEqual(await pixel(avatar().locator('canvas')), [192, 48, 64, 255])
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller))
  await open()
  const type = lang === 'en' ? 'image/webp' : 'image/jpeg'
  let blue = await make(type, '#2040b0')
  const marker = Buffer.from('synthetic-jpeg-comment')
  if (type === 'image/jpeg') {
    // Insert a JPEG comment after the start-of-image marker.
    blue = Buffer.concat([blue.subarray(0, 2), Buffer.from([255, 254, 0, marker.length + 2]), marker, blue.subarray(2)])
  }
  await select('blue.' + type.split('/')[1], type, blue)
  await page.waitForFunction(() => document.querySelector('[role=dialog] canvas')?.getContext('2d').getImageData(96, 96, 1, 1).data[2] > 150)
  await save()
  assert.ok((await pixel(avatar().locator('canvas')))[2] > 150)
  assert.equal(uploads.length, 2)
  assert.equal(uploads[1].includes(marker), false)
  if (lang === 'de') {
    assert.ok((await api.put('/api/auth/pin', { data: { password: credentials.password, pin: '1234' } })).ok())
    const locked = await context.newPage()
    let requested = false
    locked.on('request', req => { if (new URL(req.url()).pathname === path) requested = true })
    await locked.addInitScript(() => localStorage.removeItem('lastActive'))
    await locked.goto('/profile')
    await locked.locator('h1 bdi').waitFor()
    assert.equal(await locked.locator('canvas').count(), 0)
    assert.equal(requested, false)
    for (const name of '1234') await locked.getByRole('button', { name, exact: true }).tap()
    await locked.locator('main canvas').waitFor()
    assert.equal(requested, true)
    await locked.close()
  }
  if (lang === 'en') {
    await api.post('/api/auth/logout')
    await register('secondpic')
    // An already open tab must not be able to delete the new account's picture.
    await open()
    page.once('dialog', d => d.accept())
    const [rejected] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname === path),
      actions().nth(1).tap(),
    ])
    assert.equal(rejected.status(), 409)
    await modal().getByRole('alert').waitFor()
    await page.reload()
    await open()
    assert.equal(await avatar().textContent(), 'A')
    assert.equal(await modal().locator('canvas').count(), 0)
    await api.post('/api/auth/logout')
    assert.ok((await api.post('/api/auth/login', { data: credentials })).ok())
    await page.reload()
    assert.ok((await pixel(avatar().locator('canvas')))[2] > 150)
  }
  await open()
  page.once('dialog', d => d.accept())
  await actions().nth(1).tap()
  await modal().waitFor({ state: 'hidden' })
  await page.reload()
  await open()
  assert.equal(await avatar().textContent(), 'A')
  assert.equal(await modal().locator('canvas').count(), 0)
  await context.close()
  console.log('Picture passed', lang)
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    for (const lang of ['en', 'de', 'af', 'da', 'nl', 'sv']) await check(browser, lang)
  } finally { await browser.close() }
})()
