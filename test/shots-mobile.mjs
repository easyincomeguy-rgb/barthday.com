import { chromium, devices } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BASE = 'http://localhost:4173/'
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
const m = await ctx.newPage()
await m.goto(BASE, { waitUntil: 'networkidle' })
await m.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('hiroeru-db'); q.onsuccess = q.onerror = q.onblocked = () => r() }))
await m.reload({ waitUntil: 'networkidle' })

await m.getByRole('button', { name: '＋ 新規案件' }).click()
await m.getByPlaceholder('山田').fill('鈴木')
await m.getByPlaceholder('太郎').fill('一郎')
await m.getByPlaceholder('東京都〇〇区…').fill('大阪府大阪市北区3-3')
await m.getByRole('button', { name: /作成して計測へ/ }).click()
await m.waitForSelector('.stage-empty')
await m.setInputFiles('input[type=file][accept*="pdf"]', path.join(__dirname, 'sample.pdf'))
await m.waitForFunction(() => { const c = document.querySelector('.stage canvas'); return c && c.width > 0 })
await m.waitForTimeout(500)
await m.screenshot({ path: '/tmp/shot-mobile-editor.png' })
// open the measurement drawer
await m.locator('.side-toggle').click()
await m.waitForTimeout(500)
await m.screenshot({ path: '/tmp/shot-mobile-panel.png' })
await browser.close()
console.log('mobile shots done')
