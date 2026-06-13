import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BASE = 'http://localhost:4173/'
const results = []
const ok = (n) => { results.push(['PASS', n]); console.log('  ✓', n) }
const bad = (n, e) => { results.push(['FAIL', n, e]); console.log('  ✗', n, '—', e) }

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
page.on('pageerror', (e) => console.log('  [pageerror]', e.message))
page.on('console', (m) => { if (m.type() === 'error') console.log('  [console.error]', m.text()) })

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  // clear any prior data for a clean run
  await page.evaluate(() => new Promise((res) => { const r = indexedDB.deleteDatabase('hiroeru-db'); r.onsuccess = r.onerror = r.onblocked = () => res() }))
  await page.reload({ waitUntil: 'networkidle' })

  // 1. landing
  await page.getByText('案件一覧').waitFor({ timeout: 5000 })
  ok('トップ（案件一覧）が表示される')

  // 2. create project
  await page.getByRole('button', { name: '＋ 新規案件' }).click()
  await page.getByPlaceholder('山田').fill('山田')
  await page.getByPlaceholder('太郎').fill('太郎')
  await page.getByPlaceholder('東京都〇〇区…').fill('東京都新宿区1-2-3')
  await page.getByRole('button', { name: /作成して計測へ/ }).click()
  await page.waitForSelector('.stage-empty', { timeout: 5000 })
  ok('新規案件を作成しエディタに遷移')

  // 3. upload PDF
  await page.setInputFiles('input[type=file][accept*="pdf"]', path.join(__dirname, 'sample.pdf'))
  await page.waitForFunction(() => {
    const c = document.querySelector('.stage canvas')
    return c && c.width > 0 && c.height > 0
  }, { timeout: 10000 })
  ok('PDFを取り込みcanvasに描画')

  // 3b. auto-extract candidates (抽出は非同期なので確定するまで待つ)
  await page.waitForFunction(() => {
    const el = [...document.querySelectorAll('.side .panel')].find((p) => p.textContent.includes('自動抽出'))
    return el && /(件見つけました|スキャン画像|見つかりません)/.test(el.textContent)
  }, { timeout: 8000 })
  const candNote = await page.locator('.side .panel', { hasText: '自動抽出' }).innerText()
  if (/\d+\s*件/.test(candNote) || /見つけました/.test(candNote)) ok('寸法候補の自動抽出メッセージ表示: ' + candNote.replace(/\s+/g, ' ').slice(0, 60))
  else bad('自動抽出メッセージ', candNote)

  // helper to get stage-scroll box
  const box = await page.locator('.stage-scroll').boundingBox()
  const at = (dx, dy) => ({ x: box.x + dx, y: box.y + dy })

  // 4. calibration: two points 200px apart on screen = 4.0m
  await page.getByRole('button', { name: /縮尺校正/ }).first().click()
  let p = at(400, 300); await page.mouse.click(p.x, p.y)
  p = at(600, 300); await page.mouse.click(p.x, p.y)
  await page.getByText('縮尺の校正').waitFor({ timeout: 4000 })
  await page.getByPlaceholder('例: 3640').fill('4')
  await page.locator('.modal select').selectOption('m')
  await page.getByRole('button', { name: 'この縮尺で確定' }).click()
  await page.locator('.cal-badge.ok').waitFor({ timeout: 4000 })
  ok('縮尺校正が完了（校正済バッジ表示）')

  // 5. distance measure: 100px apart on screen should be 2.000 m (役物 既定0寸=水平)
  await page.locator('.mode-btn', { hasText: '距離' }).click()
  p = at(400, 500); await page.mouse.click(p.x, p.y)
  p = at(500, 500); await page.mouse.click(p.x, p.y)
  await page.waitForTimeout(300)
  const distText = await page.locator('.measure-list .m-item').last().locator('.mi-val').innerText()
  const distVal = parseFloat(distText.replace(/[^0-9.]/g, ''))
  if (Math.abs(distVal - 2.0) < 0.05) ok(`距離計測が正確: 100px→${distVal}m（期待2.0m）`)
  else bad('距離計測の値', `${distText} (parsed ${distVal})`)

  // 6. area measure (roof): rectangle 200x100 screen px
  await page.locator('.mode-btn', { hasText: '面積' }).click()
  await page.waitForTimeout(100)
  const areaActive = await page.locator('.mode-btn.active', { hasText: '面積' }).count()
  await page.locator('.cat-btn', { hasText: '屋根面' }).click()
  for (const [dx, dy] of [[600, 600], [800, 600], [800, 700], [600, 700]]) {
    p = at(dx, dy); await page.mouse.click(p.x, p.y); await page.waitForTimeout(100)
  }
  const confirmBtn = page.locator('.stage-tools button', { hasText: '確定' })
  const confirmVisible = await confirmBtn.count()
  console.log(`    [debug] area mode active=${areaActive}, 確定ボタン=${confirmVisible}, box=${Math.round(box.width)}x${Math.round(box.height)}`)
  await page.screenshot({ path: '/tmp/area-step.png' })
  if (confirmVisible) await confirmBtn.click()
  await page.waitForTimeout(400)
  const afterCount = await page.locator('.measure-list .m-item').count()
  await page.screenshot({ path: '/tmp/after-confirm.png' })
  console.log(`    [debug] 確定後の計測件数=${afterCount}`)
  const roofTot = await page.locator('.tot', { hasText: '屋根面積' }).locator('.v').innerText()
  const roofVal = parseFloat(roofTot.replace(/[^0-9.]/g, ''))
  // 200x100 screen px = (200*mPerPx)*(100*mPerPx). mPerPx=4/200=0.02 → 4m*2m=8㎡ ×1.077(4寸)=8.6
  if (Math.abs(roofVal - 8.6) < 0.3) ok(`屋根面積が正確: ${roofVal}㎡（期待≈8.6 = 8㎡×4寸係数）`)
  else bad('屋根面積の値', `${roofTot} (parsed ${roofVal})`)

  // 7. CSV export triggers a download with real content
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 4000 }),
    page.getByRole('button', { name: /CSV出力/ }).click(),
  ])
  const dlPath = await dl.path()
  const { readFileSync } = await import('fs')
  const csv = dlPath ? readFileSync(dlPath, 'utf8') : ''
  if (csv.includes('案件ID') && csv.includes('屋根面積')) ok('CSV出力に正しい内容（' + csv.split('\n').length + '行, file=' + dl.suggestedFilename() + '）')
  else bad('CSV出力の内容', csv.slice(0, 80))

  // 8. persistence after reload
  await page.waitForTimeout(700) // allow autosave
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.locator('table.projects tbody tr, .proj-card').first().click()
  await page.waitForTimeout(800)
  const count = await page.locator('.measure-list .m-item').count()
  if (count >= 2) ok(`再読込後も計測が保持: ${count}件`)
  else bad('永続化', `計測 ${count}件`)

  // back button works
  await page.getByRole('button', { name: '← 一覧' }).click()
  await page.getByText('案件一覧').waitFor({ timeout: 3000 })
  ok('一覧へ戻れる')

} catch (e) {
  bad('実行中に例外', e.message)
  console.error(e)
} finally {
  const fails = results.filter((r) => r[0] === 'FAIL')
  console.log(`\n=== ${results.length - fails.length}/${results.length} passed ===`)
  await browser.close()
  process.exit(fails.length ? 1 : 0)
}
