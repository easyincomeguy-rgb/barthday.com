// pdf.js — pdfjs-dist の薄いラッパー
// worker のソースを文字列として同梱し、Blob URL から起動する。
// これにより「ローカルサーバ無し（file://）でHTMLをダブルクリック」しても動作する。
import * as pdfjsLib from 'pdfjs-dist'
import workerCode from 'pdfjs-dist/build/pdf.worker.min.mjs?raw'

const workerBlob = new Blob([workerCode], { type: 'text/javascript' })
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob)

export async function loadPdf(arrayBuffer) {
  const task = pdfjsLib.getDocument({ data: arrayBuffer })
  return await task.promise
}

// 1ページを scale 倍でcanvasに描画して返す
export async function renderPage(pdf, pageNum, renderScale) {
  const page = await pdf.getPage(pageNum)
  const viewport = page.getViewport({ scale: renderScale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  const ctx = canvas.getContext('2d')
  await page.render({ canvasContext: ctx, viewport }).promise
  // scale=1 の基準サイズ（計測座標の基準）
  const base = page.getViewport({ scale: 1 })
  return { canvas, baseWidth: base.width, baseHeight: base.height }
}

// スキャンPDFから「寸法らしき数字」を抽出（自動抽出の表示用）
// 戻り値: [{ str, num, unit, x, y }]  座標は scale=1 viewport 基準
export async function extractDimensionCandidates(pdf, pageNum) {
  const page = await pdf.getPage(pageNum)
  const viewport = page.getViewport({ scale: 1 })
  let content
  try {
    content = await page.getTextContent()
  } catch {
    return { candidates: [], hasTextLayer: false }
  }
  const items = content.items || []
  if (items.length === 0) return { candidates: [], hasTextLayer: false }

  const candidates = []
  for (const it of items) {
    const str = (it.str || '').trim()
    if (!str) continue
    const parsed = parseDimension(str)
    if (!parsed) continue
    // transform: [a,b,c,d,e,f] → e,f が位置（PDF座標, 左下原点）
    const tr = it.transform || [1, 0, 0, 1, 0, 0]
    const x = tr[4]
    const yPdf = tr[5]
    const y = viewport.height - yPdf // canvas座標（左上原点）へ反転
    candidates.push({ str, num: parsed.num, unit: parsed.unit, x, y })
  }
  return { candidates, hasTextLayer: true }
}

// 文字列から寸法数値を取り出す。建築図でよくある表記に対応。
function parseDimension(s) {
  const cleaned = s.replace(/[，、]/g, '').replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0),
  )
  // 寸（勾配）表記
  const sun = cleaned.match(/^(\d+(?:\.\d+)?)\s*寸$/)
  if (sun) return { num: parseFloat(sun[1]), unit: '寸' }
  // 単位付き
  const withUnit = cleaned.match(/^(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(mm|cm|m|㎜|㎝|ｍ)$/i)
  if (withUnit) {
    return { num: parseFloat(withUnit[1].replace(/,/g, '')), unit: withUnit[2].toLowerCase() }
  }
  // 単位なしの数字（建築図の寸法線はmm数値が多い）。3〜6桁を寸法候補とする
  const bare = cleaned.match(/^(\d{3,6})$/)
  if (bare) return { num: parseFloat(bare[1]), unit: 'mm?' }
  return null
}
