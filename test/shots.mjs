import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BASE = 'http://localhost:4173/'
const browser = await chromium.launch()

// ---- Desktop ----
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('hiroeru-db'); q.onsuccess = q.onerror = q.onblocked = () => r() }))
await page.reload({ waitUntil: 'networkidle' })

// seed two projects via UI
async function makeProject(last, first, addr) {
  await page.getByRole('button', { name: '＋ 新規案件' }).click()
  await page.getByPlaceholder('山田').fill(last)
  await page.getByPlaceholder('太郎').fill(first)
  await page.getByPlaceholder('東京都〇〇区…').fill(addr)
  await page.getByRole('button', { name: /作成して計測へ/ }).click()
  await page.waitForSelector('.stage-empty')
}
await makeProject('田中', '花子', '神奈川県横浜市西区2-1')
// add a PDF + measurements to this one
await page.setInputFiles('input[type=file][accept*="pdf"]', path.join(__dirname, 'sample.pdf'))
await page.waitForFunction(() => { const c = document.querySelector('.stage canvas'); return c && c.width > 0 })
const box = await page.locator('.stage-scroll').boundingBox()
const at = (dx, dy) => ({ x: box.x + dx, y: box.y + dy })
await page.getByRole('button', { name: /縮尺校正/ }).first().click()
let p = at(400, 300); await page.mouse.click(p.x, p.y)
p = at(600, 300); await page.mouse.click(p.x, p.y)
await page.getByPlaceholder('例: 3640').fill('3.64')
await page.locator('.modal select').selectOption('m')
await page.getByRole('button', { name: 'この縮尺で確定' }).click()
await page.locator('.cal-badge.ok').waitFor()
// roof area
await page.locator('.mode-btn', { hasText: '面積' }).click()
await page.locator('.cat-btn', { hasText: '屋根面' }).click()
for (const [dx, dy] of [[260, 230], [560, 160], [560, 240], [260, 320]]) { p = at(dx, dy); await page.mouse.click(p.x, p.y); await page.waitForTimeout(60) }
await page.locator('.stage-tools button', { hasText: '確定' }).click()
// a wall + opening + meter
await page.locator('.mode-btn', { hasText: '面積' }).click()
await page.locator('.cat-btn', { hasText: '外壁' }).click()
for (const [dx, dy] of [[260, 330], [560, 330], [560, 500], [260, 500]]) { p = at(dx, dy); await page.mouse.click(p.x, p.y); await page.waitForTimeout(60) }
await page.locator('.stage-tools button', { hasText: '確定' }).click()
await page.locator('.mode-btn', { hasText: '距離' }).click()
p = at(300, 300); await page.mouse.click(p.x, p.y)
p = at(400, 230); await page.mouse.click(p.x, p.y)
await page.waitForTimeout(300)
await page.screenshot({ path: '/tmp/shot-editor.png' })
// check overflow
const ov = await page.evaluate(() => ({ bodyH: document.body.scrollHeight, win: window.innerHeight, editorH: document.querySelector('.editor')?.getBoundingClientRect().height }))
console.log('overflow check:', JSON.stringify(ov))

await page.getByRole('button', { name: '← 一覧' }).click()
await makeProject('佐藤', '健一', '東京都品川区5-6')
await page.getByRole('button', { name: '← 一覧' }).click()
await page.waitForTimeout(300)
await page.screenshot({ path: '/tmp/shot-list.png' })

// ---- Mobile ----
const m = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await m.goto(BASE, { waitUntil: 'networkidle' })
await m.waitForTimeout(400)
await m.screenshot({ path: '/tmp/shot-mobile-list.png' })
await m.locator('.proj-card').first().click()
await m.waitForTimeout(600)
await m.screenshot({ path: '/tmp/shot-mobile-editor.png' })
await m.locator('.side-toggle').click()
await m.waitForTimeout(400)
await m.screenshot({ path: '/tmp/shot-mobile-panel.png' })

await browser.close()
console.log('shots done')
