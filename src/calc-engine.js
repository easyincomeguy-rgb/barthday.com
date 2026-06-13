/* calc-engine.js — 数量計算の純関数群（検証済み）
 * 計算ロジックはここに集約し、UIから切り離す（テストしやすくするため）。
 */

/* 勾配係数 = √(1 + (勾配/10)^2)
 * 例: 4寸 → √(1+0.16)=1.0770、6寸 → √(1+0.36)=1.1662
 * 固定表は使わず常にこの式で算出する。 */
export function pitchCoef(sun) {
  if (!sun || sun <= 0) return 1            // 水平部位
  return Math.sqrt(1 + Math.pow(sun / 10, 2))
}

/* 2点間のピクセル距離 */
export function pxDistance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

/* 折れ線（複数点）の合計ピクセル距離 */
export function pxPolylineLength(pts) {
  let s = 0
  for (let i = 0; i < pts.length - 1; i++) s += pxDistance(pts[i], pts[i + 1])
  return s
}

/* 多角形のピクセル面積（シューレース公式）。頂点は順序付き配列 [{x,y},...] */
export function pxPolygonArea(pts) {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length]
    s += p.x * q.y - q.x * p.y
  }
  return Math.abs(s) / 2
}

/* 校正係数: 実寸(m) ÷ ピクセル距離 = m/px */
export function calibration(realMeters, pxLen) {
  if (pxLen <= 0) return 0
  return realMeters / pxLen                  // m per pixel
}

/* 実寸長(m) = ピクセル距離 × 校正係数 */
export function realLength(pxLen, mPerPx) {
  return pxLen * mPerPx
}

/* 実寸面積(㎡) = ピクセル面積 × 校正係数^2 */
export function realArea(pxArea, mPerPx) {
  return pxArea * mPerPx * mPerPx
}

/* 屋根面積 = 水平投影面積 × 勾配係数 */
export function roofArea(projectedAreaM2, sun) {
  return projectedAreaM2 * pitchCoef(sun)
}

/* 役物メーター = 長さ × 勾配係数（棟など水平は sun=0 で係数1.00） */
export function partMeter(lengthM, sun) {
  return lengthM * pitchCoef(sun)
}

/* 開口部1つの面積 = 幅 × 高さ × 数量 */
export function openingArea(wM, hM, n) {
  return wM * hM * (n || 1)
}

/* 開口部1つの周囲シーリング長 = 2×(幅+高さ) × 数量 */
export function openingPerimeter(wM, hM, n) {
  return 2 * (wM + hM) * (n || 1)
}

/* 外壁正味面積 = 総壁面積 − 開口部合計（負にならないよう0で下限） */
export function netWallArea(grossWallM2, totalOpeningM2) {
  return Math.max(0, grossWallM2 - totalOpeningM2)
}

/* 集計: measurements を分類して合計を返す */
export function summarize(items) {
  let roofTotal = 0, wallGross = 0, openTotal = 0, sealOpen = 0
  const meterByPart = {}

  for (const it of items) {
    if (it.category === 'roof') roofTotal += roofArea(it.areaM2, it.sun)
    if (it.category === 'wall') wallGross += it.areaM2
    if (it.category === 'opening') {
      openTotal += openingArea(it.wM, it.hM, it.n)
      if (it.seal) sealOpen += openingPerimeter(it.wM, it.hM, it.n)
    }
    if (it.category === 'meter') {
      const v = partMeter(it.lengthM, it.sun)
      meterByPart[it.part] = (meterByPart[it.part] || 0) + v
    }
  }
  return { roofTotal, wallGross, openTotal, wallNet: netWallArea(wallGross, openTotal), sealOpen, meterByPart }
}
