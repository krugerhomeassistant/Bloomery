const assert = require('node:assert/strict')

module.exports = async function checkInfo(page, trigger) {
  await trigger.focus()
  const top = await page.evaluate(() => scrollY)
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement) && el.scrollWidth <= el.clientWidth))
  assert.ok(await dialog.getAttribute('aria-labelledby'))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(await trigger.evaluate(el => el === document.activeElement))
  assert.equal(await page.evaluate(() => scrollY), top)
  await trigger.click()
  await dialog.getByRole('button').click()
  assert.equal(await page.evaluate(() => scrollY), top)
}
