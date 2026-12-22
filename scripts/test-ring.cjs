// Disposable test instance only. Inject a prototype into Today, never into the build.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')

function install({ extra, cancel, colors }) {
  const row = document.querySelector('[data-action]').parentElement
  const actions = [...row.querySelectorAll('[data-action]')].map((b) => b.textContent).concat(extra)
  const trigger = document.createElement('button')
  trigger.textContent = row.getAttribute('aria-label')
  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.className = 'min-h-11 w-full mt-1 rounded-xl bg-card font-bold'
  row.style.display = 'none'
  row.after(trigger)
  const dialog = document.createElement('dialog')
  dialog.className = 'bg-card text-ink rounded-xl'
  dialog.setAttribute('aria-label', trigger.textContent)
  const bottom = innerHeight - document.querySelector('nav').getBoundingClientRect().top + 12
  dialog.style.cssText = `margin:auto auto ${bottom}px;width:calc(100% - 24px);padding:12px;max-height:calc(100% - ${bottom + 12}px)`
  document.body.append(dialog)
  const area = document.createElement('div')
  dialog.append(area)
  const button = (name) => {
    const b = document.createElement('button')
    b.className = 'bg-canvas rounded-xl font-bold'
    b.style.cssText = 'min-height:48px;min-width:48px;padding:4px 10px;font-size:1rem;overflow-wrap:anywhere'
    b.textContent = name
    if (trigger.dataset.mode === 'spaced' && colors[name]) {
      // Match the daily log's category dots. Keep the label and hit area intact.
      const dot = document.createElement('span')
      dot.setAttribute('aria-hidden', 'true')
      dot.style.cssText =
        'display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px;pointer-events:none'
      dot.style.backgroundColor = colors[name]
      b.prepend(dot)
    }
    b.onclick = () => dialog.close(name)
    return b
  }
  const close = button(cancel)
  close.style.width = '100%'
  close.style.marginTop = '8px'
  dialog.append(close)
  dialog.onclose = () => trigger.focus()
  trigger.onclick = () => {
    const { count, mode } = trigger.dataset
    const labels = actions.slice(0, Number(count))
    if (trigger.dataset.long) labels[0] = trigger.dataset.long
    const buttons = labels.map(button)
    area.replaceChildren(...buttons)
    area.style.cssText = 'position:relative;display:grid;gap:8px'
    if (mode === 'spaced') area.style.gap = '10px'
    close.style.marginTop = mode === 'spaced' ? '10px' : '8px'
    dialog.showModal()
    dialog.dataset.layout = 'list'
    if (mode !== 'ring' || buttons.length < 4 || parseFloat(getComputedStyle(close).fontSize) > 16) return
    // Clockwise from noon. Reject the entire ring if any pair has less than 8px clearance.
    const size = area.clientWidth
    area.style.height = size + 'px'
    const boxes = buttons.map((b, i) => {
      b.style.position = 'absolute'
      b.style.whiteSpace = 'nowrap'
      const angle = (2 * Math.PI * i) / buttons.length
      b.style.left = ((size - b.offsetWidth) * (1 + Math.sin(angle))) / 2 + 'px'
      b.style.top = ((size - b.offsetHeight) * (1 - Math.cos(angle))) / 2 + 'px'
      return b.getBoundingClientRect()
    })
    if (
      dialog.scrollHeight > dialog.clientHeight ||
      boxes.some(
        (a, i) =>
          a.width > size ||
          boxes
            .slice(i + 1)
            .some(
              (b) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom) < 8,
            ),
      )
    ) {
      area.style.height = ''
      area.replaceChildren(...buttons.map((b) => button(b.textContent)))
      area.firstChild.focus()
    } else dialog.dataset.layout = 'ring'
  }
}

async function check(browser, lang, width, colorScheme) {
  const p = await browser.newPage({
    baseURL: 'http://127.0.0.1:38439',
    locale: lang,
    colorScheme,
    hasTouch: true,
    viewport: { width, height: 640 },
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(12000)
  const api = p.request
  const username = 'ring' + Math.random().toString(36).slice(2, 12)
  assert.ok(
    (
      await api.post('/api/auth/register', {
        data: { username, display_name: 'Alex', password: 'synthetic-only', lang },
      })
    ).ok(),
  )
  assert.ok((await api.put('/api/profile', { data: { onboarded: true } })).ok())
  const { categories } = await (await api.get('/api/catalog?lang=' + lang)).json()
  const extra = ['skin', 'hair', 'mind', 'activity', 'period_products'].map(
    (id) => categories.find((c) => c.id === id).title,
  )
  const cancel =
    lang === 'en'
      ? 'Cancel'
      : fs
          .readFileSync(__dirname + '/../frontend/src/locales/' + lang + '.ts', 'utf8')
          .match(/"Cancel": "([^"]+)"/)[1]
  await p.goto('/')
  const original = p.locator('[data-action]')
  await original.first().waitFor()
  await p.evaluate(() => document.fonts.ready)
  const names = (await original.allTextContents()).concat(extra)
  assert.equal(names.length, 8)
  let writes = 0
  p.on('request', (r) => {
    if (r.url().includes('/api/logs/') && r.method() !== 'GET') writes++
  })
  const colors = Object.fromEntries(categories.map((c) => [c.title, c.color]))
  await p.evaluate(install, { extra, cancel, colors })
  const trigger = p
    .locator('button[aria-haspopup=dialog]')
    .filter({ hasText: await p.locator('[role=group]:has([data-action])').getAttribute('aria-label') })
  const dialog = p.locator('dialog')
  const nav = (await p.locator('nav').boundingBox()).y
  assert.equal(
    await p.evaluate(() => document.documentElement.classList.contains('dark')),
    colorScheme === 'dark',
  )
  const origin = await trigger.boundingBox()
  assert.ok(origin.height >= 44 && origin.y + origin.height < nav)
  const setup = (count, mode) => trigger.evaluate((b, d) => Object.assign(b.dataset, d), { count, mode })
  await setup(4, 'ring')
  if (process.env.ORCA) {
    await p.bringToFront()
    await p.waitForLoadState('networkidle')
    await p.waitForFunction(() => document.hasFocus())
  }
  await trigger.focus()
  const pause = async () => {
    if (process.env.ORCA) await p.waitForTimeout(900)
  }
  await pause()
  assert.ok(await trigger.evaluate((b) => b === document.activeElement))
  await p.keyboard.press('Enter')
  await pause()
  for (const name of [...names.slice(0, 4), cancel]) {
    assert.equal(await p.evaluate(() => document.activeElement.textContent), name)
    await pause()
    if (name !== cancel) await p.keyboard.press('Tab')
  }
  await p.keyboard.press('Escape')
  await pause()
  assert.ok(await trigger.evaluate((b) => b === document.activeElement))
  for (const count of [0, 1, 2, 3, 4, 5, 6, 7, 8])
    for (const mode of ['list', 'ring', 'spaced']) {
      await setup(count, mode)
      await trigger.tap()
      const layout = await dialog.getAttribute('data-layout')
      if (count < 4 || mode !== 'ring') assert.equal(layout, 'list')
      if (mode === 'spaced' && count >= 4) {
        const markers = dialog.locator('button span')
        assert.equal(await markers.count(), count - 1)
        assert.ok(
          await markers.evaluateAll((els) =>
            els.every((el) => el.offsetWidth === 8 && el.style.backgroundColor),
          ),
        )
      }
      const box = await dialog.boundingBox()
      assert.ok(box.y + box.height <= nav - 10)
      const snapshot = await dialog.ariaSnapshot()
      for (const name of [...names.slice(0, count), cancel]) assert.ok(snapshot.includes(name), name)
      const stats = await dialog.evaluate((d, o) => {
        const result = { distance: 0, miss: 0, wrong: 0, points: 0, scroll: 0 }
        const bounds = d.getBoundingClientRect()
        if (d.scrollWidth > d.clientWidth) throw Error('horizontal overflow')
        for (const b of d.querySelectorAll('div button')) {
          if (b.offsetWidth < 44 || b.offsetHeight < 44 || b.scrollWidth > b.clientWidth)
            throw Error('target')
          if (b.getBoundingClientRect().bottom > bounds.bottom) result.scroll++
          b.scrollIntoView({ block: 'nearest' })
          const r = b.getBoundingClientRect(),
            x = r.x + r.width / 2,
            y = r.y + r.height / 2
          result.distance += Math.hypot(x - o.x - o.width / 2, y - o.y - o.height / 2)
          for (let dx = -32; dx <= 32; dx += 8)
            for (let dy = -32; dy <= 32; dy += 8) {
              const hit = document.elementFromPoint(x + dx, y + dy)
              result.points++
              if (hit !== b) result.miss++
              if (hit !== b && hit?.matches('button')) result.wrong++
            }
        }
        d.scrollTop = 0
        return result
      }, origin)
      console.log(JSON.stringify({ lang, width, colorScheme, count, mode, layout, ...stats }))
      if (process.env.PICS && lang === 'de' && width === 412 && colorScheme === 'light' && count === 4)
        await p.screenshot({ path: process.env.PICS + '/' + mode + '.png' })
      await dialog.getByRole('button', { name: cancel, exact: true }).tap()
      assert.ok(await trigger.evaluate((b) => b === document.activeElement))
    }
  await setup(4, 'ring')
  await trigger.tap()
  await dialog.getByRole('button', { name: names[1], exact: true }).tap()
  assert.equal(await dialog.evaluate((d) => d.returnValue), names[1])
  const long = names.join(' · ')
  await trigger.evaluate((b, label) => (b.dataset.long = label), long)
  await trigger.tap()
  assert.equal(await dialog.getAttribute('data-layout'), 'list')
  await dialog.getByRole('button', { name: long, exact: true }).waitFor()
  await dialog.getByRole('button', { name: cancel, exact: true }).tap()
  await trigger.evaluate((b) => delete b.dataset.long)
  await p.evaluate(() => (document.documentElement.style.fontSize = '200%'))
  await trigger.tap()
  assert.equal(await dialog.getAttribute('data-layout'), 'list')
  assert.ok(await dialog.evaluate((d) => d.scrollWidth === d.clientWidth))
  await dialog.getByRole('button', { name: cancel, exact: true }).tap()
  await p.evaluate(() => (document.documentElement.style.fontSize = ''))
  await p.locator('button.bg-pink-600.min-h-12').tap()
  await p.locator('[role=dialog]').waitFor()
  assert.equal(writes, 0)
  await p.close()
}

;(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !process.env.ORCA,
    args: ['--force-renderer-accessibility'],
  })
  try {
    if (process.env.ORCA) return await check(browser, 'de', 412, 'light')
    for (const lang of ['de', 'en', 'af', 'da', 'nl', 'sv']) {
      for (const width of [412, 320])
        for (const theme of ['light', 'dark']) await check(browser, lang, width, theme)
    }
  } finally {
    await browser.close()
  }
})()
