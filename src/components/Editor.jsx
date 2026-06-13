import { useEffect, useRef, useState, useCallback } from 'react'
import { loadPdf, extractDimensionCandidates } from '../pdf.js'
import { savePdf, getPdf, saveProject } from '../storage.js'
import {
  pxDistance, pxPolylineLength, pxPolygonArea,
  calibration as calcCalibration, realLength, realArea, pitchCoef,
} from '../calc-engine.js'
import {
  CATEGORIES, fmt, fullName, computeTotals, finalValue, buildReport, buildCsv, download,
} from '../helpers.js'
import SidePanel from './SidePanel.jsx'

const FREEHAND = { w: 1240, h: 877 }
const TAP_THRESHOLD = 8     // これ以下の移動はタップ＝打点
const CLOSE_PX = 16         // 始点に近づいたら多角形を閉じる（画面px）
const PART_PRESETS = ['棟', 'ケラバ', '軒先', '雨押え', '笠木', '水切り', '破風', '幕板']
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
// crypto.randomUUID はセキュアコンテキスト限定。LAN上のhttp等でも動くようフォールバック
const uid = () => (globalThis.crypto?.randomUUID
  ? crypto.randomUUID()
  : 'm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9))

export default function Editor({ projectId, onBack, showToast, loadProject }) {
  const [project, setProject] = useState(null)
  const [mode, setMode] = useState('pdf')             // 'pdf' | 'freehand'
  const [measurements, setMeasurements] = useState([])
  const [calib, setCalib] = useState(null)            // {mPerPx, refLengthM, refPxLen}
  const [base, setBase] = useState({ w: FREEHAND.w, h: FREEHAND.h })
  const [hasPdf, setHasPdf] = useState(false)
  const [candidates, setCandidates] = useState([])
  const [showCand, setShowCand] = useState(true)
  const [candNote, setCandNote] = useState('')

  // ツール状態
  const [tool, setTool] = useState('distance')        // 'pan'|'calib'|'distance'|'area'
  const [category, setCategory] = useState('roof')    // area時: roof/wall/opening
  const [roofSun, setRoofSun] = useState(4)           // 屋根面の勾配（既定4寸）
  const [meterSun, setMeterSun] = useState(0)         // 役物の勾配（既定0＝水平）
  const [partName, setPartName] = useState('棟')
  const [seal, setSeal] = useState(true)

  // 描画中の下書き
  const [draft, setDraft] = useState([])
  const [cursor, setCursor] = useState(null)
  const [selId, setSelId] = useState(null)
  const [sideOpen, setSideOpen] = useState(false)
  const [calibDialog, setCalibDialog] = useState(null) // {points, pxLen}

  // ビュー（ズーム・パン）
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })

  const scrollRef = useRef(null)
  const canvasRef = useRef(null)
  const fileRef = useRef(null)
  const pdfRef = useRef(null)
  const renderTaskRef = useRef(null)
  const renderedScaleRef = useRef(0)
  const ptrs = useRef(new Map())
  const dragState = useRef(null)
  const pinchState = useRef(null)
  const saveTimer = useRef(null)

  // ---------- 読み込み ----------
  useEffect(() => {
    let alive = true
    ;(async () => {
      const p = await loadProject(projectId)
      if (!alive || !p) return
      setProject(p)
      setMode(p.mode || 'pdf')
      setMeasurements(p.measurements || [])
      setCalib(p.calibration || null)
      if ((p.mode || 'pdf') === 'pdf') {
        const rec = await getPdf(projectId)
        if (rec?.blob) {
          await openPdfBlob(rec.blob, false)
        }
      } else {
        setBase(p.base || FREEHAND)
      }
    })()
    return () => { alive = false; if (renderTaskRef.current) renderTaskRef.current.cancel?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // ---------- 自動保存 ----------
  useEffect(() => {
    if (!project) return
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      saveProject({ ...project, mode, measurements, calibration: calib, base })
    }, 500)
    return () => clearTimeout(saveTimer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measurements, calib, mode, base])

  // ---------- PDF描画 ----------
  const renderPdf = useCallback(async (scale) => {
    const pdf = pdfRef.current
    const cv = canvasRef.current
    if (!pdf || !cv) return
    try { renderTaskRef.current?.cancel?.() } catch { /* noop */ }
    const page = await pdf.getPage(1)
    const vp = page.getViewport({ scale })
    cv.width = Math.floor(vp.width)
    cv.height = Math.floor(vp.height)
    const task = page.render({ canvasContext: cv.getContext('2d'), viewport: vp })
    renderTaskRef.current = task
    try { await task.promise; renderedScaleRef.current = scale } catch { /* cancelled */ }
  }, [])

  // ズームに合わせて解像度を上げ直す（拡大時もクリック精度を保つ）
  useEffect(() => {
    if (mode !== 'pdf' || !pdfRef.current) return
    const dpr = window.devicePixelRatio || 1
    const want = clamp(Math.ceil(zoom * dpr * 10) / 10, 1, 4)
    if (Math.abs(want - renderedScaleRef.current) > 0.15) {
      const t = setTimeout(() => renderPdf(want), 180)
      return () => clearTimeout(t)
    }
  }, [zoom, mode, renderPdf])

  async function openPdfBlob(blob, isNew) {
    const buf = await blob.arrayBuffer()
    const pdf = await loadPdf(buf.slice(0))
    pdfRef.current = pdf
    const page = await pdf.getPage(1)
    const vp = page.getViewport({ scale: 1 })
    const b = { w: vp.width, h: vp.height }
    setBase(b)
    setHasPdf(true)
    setMode('pdf')
    renderedScaleRef.current = 0
    await renderPdf(clamp((window.devicePixelRatio || 1), 1, 3))
    // 寸法候補の自動抽出
    try {
      const { candidates: cs, hasTextLayer } = await extractDimensionCandidates(pdf, 1)
      setCandidates(cs.slice(0, 500))
      setCandNote(!hasTextLayer
        ? 'この図面は文字情報を持たないスキャン画像です。寸法は手動で計測してください。'
        : cs.length ? `自動抽出: 寸法らしき数字を ${cs.length} 件見つけました（青い印）。` : '寸法らしき数字は見つかりませんでした。')
    } catch {
      setCandidates([]); setCandNote('')
    }
    requestAnimationFrame(() => fitView(b))
    if (isNew) showToast('PDFを取り込みました')
  }

  async function handleFile(e) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) {
      showToast('PDFファイルを選んでください'); return
    }
    try {
      await openPdfBlob(f, true)
      await savePdf(projectId, f, f.name)
    } catch (err) {
      console.error(err)
      showToast('PDFの読み込みに失敗しました')
    }
  }

  function startFreehand() {
    setMode('freehand'); setHasPdf(false); pdfRef.current = null
    setCandidates([]); setCandNote('')
    setBase(FREEHAND)
    requestAnimationFrame(() => fitView(FREEHAND))
    showToast('フリーハンド入力に切替えました')
  }

  // ---------- ビュー操作 ----------
  function fitView(b = base) {
    const el = scrollRef.current
    if (!el) return
    const pw = el.clientWidth, ph = el.clientHeight
    const z = clamp(Math.min(pw / b.w, ph / b.h) * 0.92, 0.05, 12)
    setZoom(z)
    setPan({ x: (pw - b.w * z) / 2, y: (ph - b.h * z) / 2 })
  }

  function toLocal(clientX, clientY) {
    const rect = scrollRef.current.getBoundingClientRect()
    return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom }
  }
  function applyZoom(nz, clientX, clientY) {
    nz = clamp(nz, 0.05, 12)
    const rect = scrollRef.current.getBoundingClientRect()
    const cx = clientX - rect.left, cy = clientY - rect.top
    const lx = (cx - pan.x) / zoom, ly = (cy - pan.y) / zoom
    setZoom(nz)
    setPan({ x: cx - lx * nz, y: cy - ly * nz })
  }

  function onWheel(e) {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
    applyZoom(zoom * factor, e.clientX, e.clientY)
  }

  // ---------- ポインタ（タップ＝打点 / ドラッグ＝パン / ピンチ＝ズーム）----------
  function onPointerDown(e) {
    scrollRef.current.setPointerCapture?.(e.pointerId)
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()]
      pinchState.current = { startDist: Math.hypot(a.x - b.x, a.y - b.y), startZoom: zoom }
      dragState.current = null
    } else if (ptrs.current.size === 1) {
      dragState.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, startPan: { ...pan }, moved: false }
    }
  }
  function onPointerMove(e) {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    setCursor(toLocal(e.clientX, e.clientY))
    if (pinchState.current && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      applyZoom(pinchState.current.startZoom * (d / pinchState.current.startDist), (a.x + b.x) / 2, (a.y + b.y) / 2)
      return
    }
    const ds = dragState.current
    if (ds && e.pointerId === ds.id) {
      const dx = e.clientX - ds.sx, dy = e.clientY - ds.sy
      if (!ds.moved && Math.hypot(dx, dy) > TAP_THRESHOLD) ds.moved = true
      // 移動量がしきい値を超えたらドラッグ＝パン（移動ツール以外でも図面を動かせる）
      if (ds.moved) setPan({ x: ds.startPan.x + dx, y: ds.startPan.y + dy })
    }
  }
  function onPointerUp(e) {
    const ds = dragState.current
    const wasTap = ds && e.pointerId === ds.id && !ds.moved
    ptrs.current.delete(e.pointerId)
    if (ptrs.current.size < 2) pinchState.current = null
    if (ptrs.current.size === 0) dragState.current = null
    if (wasTap && tool !== 'pan') handleTap(e.clientX, e.clientY)
  }

  // ---------- 打点 ----------
  function handleTap(clientX, clientY) {
    const p = toLocal(clientX, clientY)
    if (tool === 'calib') {
      const next = [...draft, p]
      if (next.length === 2) {
        setDraft([])
        setCalibDialog({ points: next, pxLen: pxDistance(next[0], next[1]) })
      } else setDraft(next)
      return
    }
    if (tool === 'distance') {
      const next = [...draft, p]
      if (next.length === 2) { finalizeDistance(next); setDraft([]) }
      else setDraft(next)
      return
    }
    if (tool === 'area') {
      if (draft.length >= 3) {
        const first = draft[0]
        const scr = Math.hypot((first.x - p.x) * zoom, (first.y - p.y) * zoom)
        if (scr < CLOSE_PX) { finalizeArea(draft); setDraft([]); return }
      }
      setDraft([...draft, p])
    }
  }

  // ---------- 計測の確定 ----------
  function nextName(cat) {
    const n = measurements.filter((m) => m.category === cat).length + 1
    return `${CATEGORIES[cat].label}${n}`
  }
  function applyCalib(mPerPx, len, pxLen) {
    const next = { mPerPx, refLengthM: len, refPxLen: pxLen }
    setCalib(next)
    // 既存計測を新しい係数で再計算
    setMeasurements((ms) => ms.map((m) => recomputeReal(m, mPerPx)))
  }
  function recomputeReal(m, mPerPx) {
    if (!mPerPx) return { ...m, realValue: 0, perimeter: 0 }
    if (m.kind === 'distance') return { ...m, realValue: realLength(m.pxValue, mPerPx) }
    return { ...m, realValue: realArea(m.pxValue, mPerPx), perimeter: realLength(m.pxPerimeter || 0, mPerPx) }
  }
  function finalizeDistance(points) {
    const pxLen = pxDistance(points[0], points[1])
    const m = {
      id: uid(), kind: 'distance', category: 'meter',
      name: nextName('meter'), partName, sun: meterSun || 0, points,
      pxValue: pxLen, realValue: calib ? realLength(pxLen, calib.mPerPx) : 0,
    }
    setMeasurements((ms) => [...ms, m]); setSelId(m.id)
    if (!calib) showToast('打点しました。縮尺を校正すると実寸が出ます')
  }
  function finalizeArea(points) {
    if (points.length < 3) return
    const pxArea = pxPolygonArea(points)
    const pxPeri = pxPolylineLength([...points, points[0]])
    const m = {
      id: uid(), kind: 'area', category,
      name: nextName(category), sun: category === 'roof' ? (roofSun || 0) : 0,
      seal: category === 'opening' ? seal : undefined, points,
      pxValue: pxArea, pxPerimeter: pxPeri,
      realValue: calib ? realArea(pxArea, calib.mPerPx) : 0,
      perimeter: calib ? realLength(pxPeri, calib.mPerPx) : 0,
    }
    setMeasurements((ms) => [...ms, m]); setSelId(m.id)
    if (!calib) showToast('面積を作成。縮尺を校正すると㎡が出ます')
  }

  function updateMeasurement(id, patch) {
    setMeasurements((ms) => ms.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }
  function removeMeasurement(id) {
    setMeasurements((ms) => ms.filter((m) => m.id !== id))
    if (selId === id) setSelId(null)
  }

  // ---------- ツール切替 ----------
  function chooseTool(t) {
    setTool(t); setDraft([])
    if (t === 'distance') setCategory('meter')
    if (t === 'area' && category === 'meter') setCategory('roof')
  }
  function cancelDraft() { setDraft([]) }
  function undoPoint() { setDraft((d) => d.slice(0, -1)) }

  // ---------- 出力 ----------
  function exportCsv() {
    const safe = `${project.id}_${fullName(project)}`.replace(/[\\/:*?"<>|\s]+/g, '_')
    download(`${safe}.csv`, buildCsv(project, measurements), 'text/csv')
    showToast('CSVを書き出しました')
  }
  function copyReport() {
    const txt = buildReport(project, measurements)
    navigator.clipboard?.writeText(txt).then(() => showToast('計算書をコピーしました'), () => {
      download(`${project.id}_計算書.txt`, txt); showToast('計算書を保存しました')
    })
  }

  if (!project) {
    return (
      <>
        <header className="appbar"><div className="brand"><span className="logo">☀</span> ひろえる</div></header>
        <div className="empty"><div className="big">⏳</div>読み込み中…</div>
      </>
    )
  }

  const totals = computeTotals(measurements)
  const showStageEmpty = mode === 'pdf' && !hasPdf
  const liveLabel = computeLiveLabel()

  function computeLiveLabel() {
    if (!draft.length) return null
    if (tool === 'area' && draft.length >= 2) {
      const pts = cursor ? [...draft, cursor] : draft
      const a = pxPolygonArea(pts)
      const real = calib ? realArea(a, calib.mPerPx) : null
      return real != null ? `${fmt(real)} ㎡（投影）` : `${fmt(a, 0)} px²`
    }
    if ((tool === 'distance' || tool === 'calib') && draft.length >= 1 && cursor) {
      const d = pxDistance(draft[draft.length - 1], cursor)
      const real = calib ? realLength(d, calib.mPerPx) : null
      return real != null ? `${fmt(real, 3)} m` : `${fmt(d, 1)} px`
    }
    return null
  }

  return (
    <>
      <header className="appbar">
        <button className="btn ghost sm" onClick={onBack}>← <span className="lbl">一覧</span></button>
        <div className="title-block">
          <div className="t-name">{fullName(project)} 様</div>
          <div className="sub">{project.id}{project.address ? ' / ' + project.address : ''}</div>
        </div>
        <div className="spacer" />
        <div className="seg-toggle editor-seg">
          <button className={mode === 'pdf' ? 'active' : ''} onClick={() => { if (mode !== 'pdf') { setMode('pdf'); if (!hasPdf) fileRef.current?.click() } }}>PDF図面</button>
          <button className={mode === 'freehand' ? 'active' : ''} onClick={() => mode !== 'freehand' && startFreehand()}>フリーハンド</button>
        </div>
        <button className="btn ghost sm" onClick={() => fileRef.current?.click()}>📄 <span className="lbl">PDFを開く</span></button>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={handleFile} />
      </header>

      <div className="editor">
        {/* ステージ */}
        <div className="stage-pane">
          <button className="btn primary sm side-toggle" onClick={() => setSideOpen((v) => !v)}>計測パネル ⚙</button>

          <div
            className="stage-scroll"
            ref={scrollRef}
            onWheel={onWheel}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{ cursor: tool === 'pan' ? 'grab' : 'crosshair' }}
          >
            {showStageEmpty ? (
              <div className="stage-empty">
                <div className="card inner" style={{ padding: 28 }}>
                  <div className="big">📄</div>
                  <h2 style={{ margin: '6px 0' }}>立面図を取り込みましょう</h2>
                  <p className="muted" style={{ fontSize: 14 }}>スキャンした立面図PDFを開くか、フリーハンドで描いて計測できます。</p>
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 14, flexWrap: 'wrap' }}>
                    <button className="btn primary" onClick={() => fileRef.current?.click()}>📄 PDFを開く</button>
                    <button className="btn ghost" onClick={startFreehand}>✏️ フリーハンド</button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="stage" style={{ width: base.w, height: base.h, transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})` }}>
                {mode === 'pdf'
                  ? <canvas ref={canvasRef} style={{ width: base.w, height: base.h, pointerEvents: 'none' }} />
                  : <div className="freehand-bg" style={{ width: base.w, height: base.h, pointerEvents: 'none' }} />}
                <svg width={base.w} height={base.h} style={{ pointerEvents: 'none' }}>
                  {/* 自動抽出された寸法候補 */}
                  {mode === 'pdf' && showCand && candidates.map((c, i) => (
                    <g key={'c' + i}>
                      <circle className="cand-dot" cx={c.x} cy={c.y} r={2.2 / zoom} />
                      <text className="cand-label" x={c.x + 4 / zoom} y={c.y - 3 / zoom} style={{ fontSize: 11 / zoom }}>{c.str}</text>
                    </g>
                  ))}
                  {/* 確定済みの計測 */}
                  {measurements.map((m) => <MeasureShape key={m.id} m={m} zoom={zoom} selected={m.id === selId} onSelect={() => setSelId(m.id)} />)}
                  {/* 下書き */}
                  <DraftShape tool={tool} draft={draft} cursor={cursor} zoom={zoom} category={category} />
                </svg>
              </div>
            )}
          </div>

          {/* フローティングUI（stage-scrollの外＝ポインタ処理に干渉させない） */}
          {!showStageEmpty && (
            <div className="stage-overlay" onPointerDown={(e) => e.stopPropagation()}>
              {liveLabel && <div className="hint-bar">{toolHint(tool, draft.length)} ｜ <b>{liveLabel}</b></div>}
              {!liveLabel && draft.length === 0 && <div className="hint-bar">{toolHint(tool, 0)}</div>}
              {tool === 'area' && draft.length >= 1 && (
                <div className="stage-tools" style={{ left: 'auto', right: 14, top: 14 }}>
                  {draft.length >= 3 && <button className="btn primary sm" onClick={() => { finalizeArea(draft); setDraft([]) }}>✓ 確定</button>}
                  <button className="btn ghost sm" onClick={undoPoint}>↩ 1つ戻す</button>
                  <button className="btn ghost sm" onClick={cancelDraft}>× 取消</button>
                </div>
              )}
              <div className="zoom-tools">
                <button className="btn" onClick={() => applyZoom(zoom * 1.25, centerOf().x, centerOf().y)}>＋</button>
                <button className="btn" onClick={() => applyZoom(zoom / 1.25, centerOf().x, centerOf().y)}>－</button>
                <button className="btn sm" style={{ width: 44, height: 36, fontSize: 12 }} onClick={() => fitView()}>全体</button>
              </div>
              <div className={`cal-badge ${calib ? 'ok' : 'warn'}`}>
                {calib ? `校正済 1px=${(calib.mPerPx * 100).toFixed(3)}cm` : '⚠ 未校正：縮尺を合わせてください'}
              </div>
            </div>
          )}
        </div>

        {/* 右パネル */}
        <SidePanel
          open={sideOpen}
          tool={tool} onTool={chooseTool}
          category={category} onCategory={setCategory}
          roofSun={roofSun} onRoofSun={setRoofSun}
          meterSun={meterSun} onMeterSun={setMeterSun}
          partName={partName} onPartName={setPartName}
          partPresets={PART_PRESETS}
          seal={seal} onSeal={setSeal}
          calib={calib}
          measurements={measurements}
          totals={totals}
          selId={selId} onSelect={setSelId}
          onRename={(id, name) => updateMeasurement(id, { name })}
          onRemove={removeMeasurement}
          onRecalibrate={() => { chooseTool('calib'); setSideOpen(false); showToast('既知寸法の両端を2点クリックしてください') }}
          onExportCsv={exportCsv}
          onCopyReport={copyReport}
          showCand={showCand} onToggleCand={() => setShowCand((v) => !v)}
          candNote={candNote} candCount={candidates.length}
          report={buildReport(project, measurements)}
          mode={mode}
        />
      </div>

      {calibDialog && (
        <CalibDialog
          dialog={calibDialog}
          candidates={candidates}
          onCancel={() => setCalibDialog(null)}
          onConfirm={(meters) => {
            const mPerPx = calcCalibration(meters, calibDialog.pxLen)
            applyCalib(mPerPx, meters, calibDialog.pxLen)
            setCalibDialog(null)
            chooseTool('distance')
            showToast('縮尺を校正しました')
          }}
        />
      )}
    </>
  )

  function centerOf() {
    const r = scrollRef.current.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
}

function toolHint(tool, n) {
  if (tool === 'calib') return n === 0 ? '校正：既知寸法の一端をクリック' : 'もう一端をクリック'
  if (tool === 'distance') return n === 0 ? '距離：始点をクリック' : '終点をクリック'
  if (tool === 'area') return n < 3 ? '面積：頂点を順にクリック（3点以上）' : '始点付近をクリックか「確定」で閉じる'
  if (tool === 'pan') return '指/マウスでドラッグして移動'
  return ''
}

function MeasureShape({ m, zoom, selected, onSelect }) {
  const cat = m.category
  const mid = m.points.reduce((a, p) => ({ x: a.x + p.x / m.points.length, y: a.y + p.y / m.points.length }), { x: 0, y: 0 })
  const val = finalValue(m)
  const unit = CATEGORIES[cat].unit
  const label = `${m.name} ${fmt(val, val < 10 ? 2 : 1)}${unit}`
  return (
    <g onPointerDown={(e) => { e.stopPropagation(); onSelect() }} style={{ pointerEvents: 'visiblePainted', cursor: 'pointer' }}>
      {m.kind === 'area' ? (
        <polygon className={`poly ${cat === 'roof' ? 'roof' : ''}`} points={m.points.map((p) => `${p.x},${p.y}`).join(' ')}
          style={{ strokeWidth: (selected ? 3.5 : 2.5) / zoom }} />
      ) : (
        <polyline className="seg" points={m.points.map((p) => `${p.x},${p.y}`).join(' ')} style={{ strokeWidth: (selected ? 3.5 : 2.5) / zoom }} />
      )}
      {m.points.map((p, i) => <circle key={i} className="pt" cx={p.x} cy={p.y} r={(selected ? 5 : 4) / zoom} style={{ strokeWidth: 2 / zoom }} />)}
      <text className="measure-label" x={mid.x} y={mid.y} textAnchor="middle" style={{ fontSize: 13 / zoom, strokeWidth: 3 / zoom }}>{label}</text>
    </g>
  )
}

function DraftShape({ tool, draft, cursor, zoom, category }) {
  if (!draft.length) return null
  const pts = draft
  const live = cursor ? [...pts, cursor] : pts
  return (
    <g style={{ pointerEvents: 'none' }}>
      {tool === 'area' && live.length >= 2 && (
        <polygon className={`poly ${category === 'roof' ? 'roof' : ''}`} points={live.map((p) => `${p.x},${p.y}`).join(' ')} style={{ strokeWidth: 2.5 / zoom, strokeDasharray: `${5 / zoom} ${4 / zoom}` }} />
      )}
      {(tool === 'distance' || tool === 'calib') && live.length >= 2 && (
        <polyline className="seg" points={live.map((p) => `${p.x},${p.y}`).join(' ')} style={{ strokeWidth: 2.5 / zoom, strokeDasharray: `${5 / zoom} ${4 / zoom}` }} />
      )}
      {pts.map((p, i) => <circle key={i} className={`pt ${i === 0 ? 'first' : ''}`} cx={p.x} cy={p.y} r={5 / zoom} style={{ strokeWidth: 2 / zoom }} />)}
    </g>
  )
}

function CalibDialog({ dialog, candidates, onCancel, onConfirm }) {
  const [val, setVal] = useState('')
  const [unit, setUnit] = useState('m')
  const meters = () => {
    const n = parseFloat(val)
    if (isNaN(n) || n <= 0) return null
    return unit === 'mm' ? n / 1000 : unit === 'cm' ? n / 100 : n
  }
  const ok = meters() != null
  // 抽出された寸法候補からの簡単入力
  const suggestions = [...new Set(candidates.filter((c) => c.unit === 'mm?' || c.unit === 'mm').map((c) => c.num))].slice(0, 8)
  return (
    <div className="modal-back" onClick={onCancel}>
      <div className="card modal" onClick={(e) => e.stopPropagation()}>
        <h2>縮尺の校正</h2>
        <p className="desc">いまクリックした2点（ピクセル距離 <b>{fmt(dialog.pxLen, 1)}px</b>）が、図面上で<b>実際に何メートルか</b>を入力してください。<br />※「1/100」などの表記は鵜呑みにせず、印字された寸法線で校正するのが正確です。</p>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: 1, marginBottom: 0 }}>
            <span>実寸</span>
            <input className="input" type="number" inputMode="decimal" value={val} autoFocus placeholder="例: 3640"
              onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && onConfirm(meters())} />
          </label>
          <select className="input" style={{ width: 90 }} value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="mm">mm</option><option value="cm">cm</option><option value="m">m</option>
          </select>
        </div>
        {suggestions.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <span className="muted" style={{ fontSize: 12 }}>図面から抽出した数値（タップで入力・mm）:</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {suggestions.map((s) => <button key={s} className="btn ghost sm" onClick={() => { setVal(String(s)); setUnit('mm') }}>{s}</button>)}
            </div>
          </div>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={onCancel}>キャンセル</button>
          <button className="btn primary" disabled={!ok} onClick={() => onConfirm(meters())}>この縮尺で確定</button>
        </div>
      </div>
    </div>
  )
}
