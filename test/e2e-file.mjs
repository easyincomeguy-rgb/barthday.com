// file:// で開いた単一HTML（＝ダウンロードしてダブルクリック）が動くか検証
import { chromium } from 'playwright'
import { fileURLToPath, pathToFileURL } from 'url'
import path from 'path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FILE = pathToFileURL(path.join(__dirname, '..', 'dist-single', 'index.html')).href
const results = []
const ok = (n) => { results.push(1); console.log('  ✓', n) }
const bad = (n, e) => { results.push(0); console.log('  ✗', n, '—', e) }

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })

try {
  await page.goto(FILE, { waitUntil: 'load' })
  await page.waitForTimeout(500)
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('hiroeru-db'); q.onsuccess = q.onerror = q.onblocked = () => r() }))
  await page.reload({ waitUntil: 'load' })

  await page.getByText('案件一覧').waitFor({ timeout: 5000 })
  ok('file:// でアプリが起動（案件一覧表示）')

  await page.getByRole('button', { name: '＋ 新規案件' }).click()
  await page.getByPlaceholder('山田').fill('テスト')
  await page.getByPlaceholder('太郎').fill('太郎')
  await page.getByRole('button', { name: /作成して計測へ/ }).click()
  await page.waitForSelector('.stage-empty', { timeout: 5000 })
  ok('新規案件を作成（IndexedDBがfile://で動作）')

  await page.setInputFiles('input[type=file][accept*="pdf"]', path.join(__dirname, 'sample.pdf'))
  await page.waitForFunction(() => { const c = document.querySelector('.stage canvas'); return c && c.width > 0 }, { timeout: 12000 })
  ok('PDFを取り込みcanvasに描画（Blobワーカーがfile://で動作）')

  const box = await page.locator('.stage-scroll').boundingBox()
  const at = (dx, dy) => ({ x: box.x + dx, y: box.y + dy })
  await page.getByRole('button', { name: /縮尺校正/ }).first().click()
  let p = at(400, 300); await page.mouse.click(p.x, p.y)
  p = at(600, 300); await page.mouse.click(p.x, p.y)
  await page.getByPlaceholder('例: 3640').fill('4')
  await page.locator('.modal select').selectOption('m')
  await page.getByRole('button', { name: 'この縮尺で確定' }).click()
  await page.locator('.cal-badge.ok').waitFor({ timeout: 4000 })
  await page.locator('.mode-btn', { hasText: '距離' }).click()
  p = at(400, 500); await page.mouse.click(p.x, p.y)
  p = at(500, 500); await page.mouse.click(p.x, p.y)
  await page.waitForTimeout(300)
  const v = await page.locator('.measure-list .m-item').last().locator('.mi-val').innerText()
  if (Math.abs(parseFloat(v.replace(/[^0-9.]/g, '')) - 2.0) < 0.05) ok('計測が正確（crypto.randomUUIDフォールバック含む）: ' + v.trim())
  else bad('計測値', v)

  // persistence on file://
  await page.waitForTimeout(700)
  await page.reload({ waitUntil: 'load' })
  await page.locator('table.projects tbody tr, .proj-card').first().click()
  await page.waitForTimeout(800)
  const cnt = await page.locator('.measure-list .m-item').count()
  if (cnt >= 1) ok(`再読込後もデータ保持: ${cnt}件`)
  else bad('永続化', cnt)

  if (errs.length === 0) ok('重大なコンソールエラーなし')
  else bad('コンソールエラー', errs.slice(0, 3).join(' | '))
} catch (e) {
  bad('例外', e.message); console.error(e)
} finally {
  const pass = results.reduce((a, b) => a + b, 0)
  console.log(`\n=== file:// ${pass}/${results.length} passed ===`)
  await browser.close()
  process.exit(pass === results.length ? 0 : 1)
}
