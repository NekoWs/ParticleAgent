import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

export async function verifySharing(browser, url) {
  const page = await browser.newPage({ locale: 'en-US', reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(15000)
  const title = name => page.getByTitle(name, { exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const file = page.locator('dialog[open] input[type=file]')
  const progress = page.locator('.transport input')
  let tick
  const show = async count => page.getByText(count + ' particles', { exact: true }).waitFor()
  const load = async count => {
    await title('Workspace menu').click()
    await file.setInputFiles({ name: 'circle.mcfunction', mimeType: 'text/plain',
      buffer: Buffer.from('# Share 星环\n/pdraw draw circle count ' + count + ' life 160') })
    await show(count)
  }
  const restored = async () => {
    await show(37)
    await title('Play').waitFor()
    assert.equal(await progress.inputValue(), tick)
  }
  try {
    await page.goto(url)
    await show('6,720')
    await load(37)
    await progress.click()
    await title('Play').waitFor()
    tick = await progress.inputValue()
    assert.ok(Number(tick) > 0)
    await title('Share image').click()
    await page.locator('#share-resolution').selectOption('custom')
    await page.locator('#share-width').fill('63')
    await page.locator('#share-size-error').waitFor()
    assert.equal(await button('Save share PNG').count(), 0)
    await page.locator('#share-width').fill('960')
    await page.locator('#share-height').fill('540')
    const preview = page.locator('.share-panel img')
    await preview.waitFor()
    // Capture the browser's second clipboard representation without changing the system clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { async write([item]) {
        window.shareHtml = await (await item.getType('text/html')).text()
      } } })
    })
    await button('Copy image').click()
    await page.getByText('Share image copied.').waitFor()
    await page.locator('.share-border input').check()
    await preview.waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), button('Save share PNG').click()])
    const buffer = await readFile(await download.path())
    assert.deepEqual([buffer.readUInt32BE(16), buffer.readUInt32BE(20)], [960, 540])
    const pixels = await preview.evaluate(img => {
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      canvas.getContext('2d').drawImage(img, 0, 0)
      return canvas.toDataURL().split(',')[1]
    })
    await page.keyboard.press('Escape')
    await load(12)
    await page.locator('.stage iframe').contentFrame().locator('body').evaluate((body, pixels) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(atob(pixels), c => c.charCodeAt(0))], 'pixels.png', { type: 'image/png' }))
      body.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: transfer }))
    }, pixels)
    await restored()
    await load(12)
    await title('Share image').click()
    await page.evaluate(() => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/html', window.shareHtml)
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData }))
    })
    await restored()
    await load(12)
    await page.setViewportSize({ width: 360, height: 780 })
    await title('Share image').click()
    await preview.waitFor()
    assert.ok(await page.locator('.share-panel').evaluate(el => el.scrollWidth <= el.clientWidth))
    await file.setInputFiles({ name: 'plain.png', mimeType: 'image/png', buffer: await page.locator('.brand').screenshot() })
    await page.getByRole('alert').waitFor()
    await show(12)
    await file.setInputFiles({ name: 'plain.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
    await page.getByRole('alert').waitFor()
    await show(12)
    await file.setInputFiles({ name: 'share.png', mimeType: 'image/png', buffer })
    await restored()
    assert.deepEqual(errors, [])
    console.log('Verified share PNG, visual-only drop, HTML paste, custom resolution and invalid image handling')
  } finally { await page.close() }
}
