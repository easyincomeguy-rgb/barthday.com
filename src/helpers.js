// helpers.js — フォーマットと集計/計算書/CSV生成
// 計算は calc-engine.js の純関数を使う（ロジックの一元化）
import { pitchCoef, roofArea, partMeter, netWallArea } from './calc-engine.js'

export const CATEGORIES = {
  roof:    { label: '屋根面', short: '屋根', icon: '🏠', unit: '㎡', kind: 'area' },
  wall:    { label: '外壁',   short: '外壁', icon: '🧱', unit: '㎡', kind: 'area' },
  opening: { label: '開口部', short: '開口', icon: '🪟', unit: '㎡', kind: 'area' },
  meter:   { label: '役物',   short: '役物', icon: '📏', unit: 'm',  kind: 'distance' },
}

export function fmt(n, digits = 2) {
  if (n == null || isNaN(n)) return '—'
  return Number(n).toLocaleString('ja-JP', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function fullName(p) {
  const n = `${p.customerLast || ''} ${p.customerFirst || ''}`.trim()
  return n || '（名称未設定）'
}

export function fmtDate(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
}

// 統一データモデルの計測リストを集計する。
// 各 measurement: { kind:'distance'|'area', category, realValue, perimeter?, sun?, partName?, seal? }
//  - distance: realValue = 実寸長(m)
//  - area    : realValue = 水平投影面積(㎡), perimeter = 実寸周長(m)
export function computeTotals(measurements) {
  let roofTotal = 0, wallGross = 0, openTotal = 0, sealOpen = 0
  const meterByPart = {}
  for (const m of measurements || []) {
    if (m.category === 'roof') roofTotal += roofArea(m.realValue || 0, m.sun || 0)
    else if (m.category === 'wall') wallGross += m.realValue || 0
    else if (m.category === 'opening') {
      openTotal += m.realValue || 0
      if (m.seal !== false) sealOpen += (m.perimeter || 0)
    } else if (m.category === 'meter') {
      const part = m.partName || '役物'
      meterByPart[part] = (meterByPart[part] || 0) + partMeter(m.realValue || 0, m.sun || 0)
    }
  }
  return { roofTotal, wallGross, openTotal, wallNet: netWallArea(wallGross, openTotal), sealOpen, meterByPart }
}

// 各計測の「最終数量」（係数適用後）
export function finalValue(m) {
  if (m.category === 'roof') return roofArea(m.realValue || 0, m.sun || 0)
  if (m.category === 'meter') return partMeter(m.realValue || 0, m.sun || 0)
  return m.realValue || 0
}

export function buildReport(project, measurements) {
  const t = computeTotals(measurements)
  const L = []
  L.push('========================================')
  L.push('  数 量 計 算 書')
  L.push('========================================')
  L.push(`案件ID   : ${project.id}`)
  L.push(`お客様   : ${fullName(project)} 様`)
  if (project.address) L.push(`住所     : ${project.postalCode ? '〒' + project.postalCode + ' ' : ''}${project.address}`)
  L.push(`作成日   : ${fmtDate(Date.now())}`)
  if (project.calibration?.mPerPx) {
    L.push(`縮尺校正 : 基準 ${fmt(project.calibration.refLengthM, 3)}m = ${fmt(project.calibration.refPxLen, 1)}px  →  ${project.calibration.mPerPx.toExponential(4)} m/px`)
  } else {
    L.push('縮尺校正 : 未校正（数値は参考値）')
  }
  L.push('----------------------------------------')
  L.push('【集計】')
  L.push(`  屋根面積   : ${fmt(t.roofTotal)} ㎡`)
  L.push(`  外壁(総)   : ${fmt(t.wallGross)} ㎡`)
  L.push(`  開口部合計 : ${fmt(t.openTotal)} ㎡`)
  L.push(`  外壁(正味) : ${fmt(t.wallNet)} ㎡   ※外壁総 − 開口部`)
  L.push(`  シーリング : ${fmt(t.sealOpen)} m   ※開口部周長`)
  const parts = Object.keys(t.meterByPart)
  if (parts.length) {
    L.push('  役物メーター:')
    for (const k of parts) L.push(`     ・${k} : ${fmt(t.meterByPart[k])} m`)
  }
  L.push('----------------------------------------')
  L.push('【計算根拠（各計測）】')
  ;(measurements || []).forEach((m, i) => {
    const c = CATEGORIES[m.category]
    let basis = ''
    if (m.kind === 'distance') basis = `ピクセル長 ${fmt(m.pxValue, 1)}px → ${fmt(m.realValue, 3)}m`
    if (m.kind === 'area') basis = `ピクセル面積 ${fmt(m.pxValue, 0)}px² → 投影 ${fmt(m.realValue, 3)}㎡`
    let extra = ''
    if ((m.category === 'roof' || m.category === 'meter') && m.sun) {
      extra = ` ×勾配係数${fmt(pitchCoef(m.sun), 4)}(${m.sun}寸)= ${fmt(finalValue(m))}${c.unit}`
    }
    L.push(`  ${i + 1}. [${c.short}] ${m.name} : ${basis}${extra}`)
  })
  L.push('========================================')
  return L.join('\n')
}

export function buildCsv(project, measurements) {
  const rows = [
    ['案件ID', project.id],
    ['お客様', fullName(project)],
    ['住所', `${project.postalCode ? '〒' + project.postalCode + ' ' : ''}${project.address || ''}`],
    ['作成日', fmtDate(Date.now())],
    [],
    ['No', '名称', '分類', '計測種別', '実寸値', '単位', '勾配(寸)', 'ピクセル値', '周長(m)'],
  ]
  ;(measurements || []).forEach((m, i) => {
    const c = CATEGORIES[m.category]
    rows.push([
      i + 1, m.name, c.label,
      m.kind === 'area' ? '面積' : '距離',
      fmt(finalValue(m), 3), c.unit, m.sun || '',
      fmt(m.pxValue, 1), m.kind === 'area' ? fmt(m.perimeter, 3) : '',
    ])
  })
  const t = computeTotals(measurements)
  rows.push([])
  rows.push(['■集計'])
  rows.push(['屋根面積', fmt(t.roofTotal), '㎡'])
  rows.push(['外壁(正味)', fmt(t.wallNet), '㎡'])
  rows.push(['開口部合計', fmt(t.openTotal), '㎡'])
  rows.push(['シーリング', fmt(t.sealOpen), 'm'])
  for (const k of Object.keys(t.meterByPart)) rows.push([`役物:${k}`, fmt(t.meterByPart[k]), 'm'])

  const esc = (v) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')
}

export function download(filename, content, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime + ';charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
