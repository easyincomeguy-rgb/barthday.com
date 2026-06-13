import { useState } from 'react'
import { CATEGORIES, fmt, finalValue } from '../helpers.js'

const SUN_PRESETS = [0, 3, 4, 5, 6, 8, 10]

export default function SidePanel(props) {
  const {
    open, tool, onTool, category, onCategory, roofSun, onRoofSun, meterSun, onMeterSun, partName, onPartName, partPresets,
    seal, onSeal, calib, measurements, totals, selId, onSelect, onRename, onRemove,
    onRecalibrate, onExportCsv, onCopyReport, showCand, onToggleCand, candNote, candCount,
    report, mode,
  } = props
  const [tab, setTab] = useState('measure') // 'measure' | 'report'

  return (
    <aside className={`side ${open ? 'open' : ''}`}>
      <div className="side-scroll">
        {/* 計測モード */}
        <div className="card panel">
          <h3><span className="dot" /> 計測モード</h3>
          <div className="mode-grid">
            <button className={`mode-btn ${tool === 'calib' ? 'active' : ''}`} onClick={() => onTool('calib')}><span className="ic">🎯</span>縮尺校正</button>
            <button className={`mode-btn ${tool === 'pan' ? 'active' : ''}`} onClick={() => onTool('pan')}><span className="ic">✋</span>移動</button>
            <button className={`mode-btn ${tool === 'distance' ? 'active' : ''}`} onClick={() => onTool('distance')}><span className="ic">📏</span>距離(役物)</button>
            <button className={`mode-btn ${tool === 'area' ? 'active' : ''}`} onClick={() => onTool('area')}><span className="ic">⬡</span>面積</button>
          </div>

          {tool === 'area' && (
            <div style={{ marginTop: 12 }}>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>分類</span>
              <div className="cat-row" style={{ marginTop: 6 }}>
                {['roof', 'wall', 'opening'].map((c) => (
                  <button key={c} className={`cat-btn ${c} ${category === c ? 'active ' + c : ''}`} onClick={() => onCategory(c)}>
                    {CATEGORIES[c].icon} {CATEGORIES[c].label}
                  </button>
                ))}
              </div>
              {category === 'roof' && <PitchPicker sun={roofSun} onSun={onRoofSun} />}
              {category === 'opening' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, fontWeight: 700 }}>
                  <input type="checkbox" checked={seal} onChange={(e) => onSeal(e.target.checked)} /> シーリング長に算入する
                </label>
              )}
            </div>
          )}

          {tool === 'distance' && (
            <div style={{ marginTop: 12 }}>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>役物の部位</span>
              <div className="cat-row" style={{ marginTop: 6 }}>
                {partPresets.map((p) => (
                  <button key={p} className={`cat-btn ${partName === p ? 'active meter' : ''}`} onClick={() => onPartName(p)}>{p}</button>
                ))}
              </div>
              <input className="input" style={{ marginTop: 8 }} value={partName} onChange={(e) => onPartName(e.target.value)} placeholder="部位名（自由入力可）" />
              <PitchPicker sun={meterSun} onSun={onMeterSun} label="勾配（棟など水平は0寸）" />
            </div>
          )}

          {tool === 'calib' && (
            <p className="muted" style={{ fontSize: 12.5, marginTop: 10, marginBottom: 0 }}>
              図面に印字された<b>既知寸法の両端</b>を2点クリックすると、実寸を入力する画面が出ます。
            </p>
          )}
        </div>

        {/* 縮尺の状態 */}
        <div className="card panel">
          <h3><span className="dot" /> 縮尺</h3>
          {calib ? (
            <div style={{ fontSize: 13 }}>
              <div>基準 <b>{fmt(calib.refLengthM, 3)}m</b> = {fmt(calib.refPxLen, 1)}px</div>
              <div className="muted">1px ≒ {(calib.mPerPx * 1000).toFixed(2)}mm</div>
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>未校正です。まず「縮尺校正」で実寸を合わせましょう。</p>
          )}
          <button className="btn ghost block sm" style={{ marginTop: 10 }} onClick={onRecalibrate}>🎯 縮尺を校正する</button>
        </div>

        {/* 自動抽出 */}
        {mode === 'pdf' && (
          <div className="card panel">
            <h3><span className="dot" /> 自動抽出（寸法候補）</h3>
            <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>{candNote || 'PDFを開くと、図面内の数字から寸法候補を自動で探します。'}</p>
            {candCount > 0 && (
              <button className="btn ghost block sm" onClick={onToggleCand}>{showCand ? '👁 候補を隠す' : '👁 候補を表示'}（{candCount}件）</button>
            )}
          </div>
        )}

        {/* タブ: 計測一覧 / 計算書 */}
        <div className="card panel">
          <div className="seg-toggle" style={{ marginBottom: 12 }}>
            <button className={tab === 'measure' ? 'active' : ''} onClick={() => setTab('measure')}>計測一覧（{measurements.length}）</button>
            <button className={tab === 'report' ? 'active' : ''} onClick={() => setTab('report')}>計算書</button>
          </div>

          {tab === 'measure' ? (
            <>
              <div className="totals" style={{ marginBottom: 12 }}>
                <div className="tot"><div className="k">屋根面積</div><div className="v">{fmt(totals.roofTotal, 1)}<small> ㎡</small></div></div>
                <div className="tot"><div className="k">外壁(正味)</div><div className="v">{fmt(totals.wallNet, 1)}<small> ㎡</small></div></div>
                <div className="tot"><div className="k">開口部</div><div className="v">{fmt(totals.openTotal, 1)}<small> ㎡</small></div></div>
                <div className="tot"><div className="k">シーリング</div><div className="v">{fmt(totals.sealOpen, 1)}<small> m</small></div></div>
              </div>
              {Object.keys(totals.meterByPart).length > 0 && (
                <div style={{ marginBottom: 12, fontSize: 13 }}>
                  <span className="muted" style={{ fontWeight: 700 }}>役物メーター：</span>
                  {Object.entries(totals.meterByPart).map(([k, v]) => <span key={k} className="chip meter" style={{ margin: '0 4px 4px 0' }}>{k} {fmt(v, 1)}m</span>)}
                </div>
              )}

              {measurements.length === 0 ? (
                <p className="muted" style={{ fontSize: 13, textAlign: 'center', padding: '12px 0' }}>まだ計測がありません。<br />図面をクリックして計測を始めましょう。</p>
              ) : (
                <div className="measure-list">
                  {measurements.map((m) => (
                    <MeasureRow key={m.id} m={m} selected={m.id === selId} onSelect={() => onSelect(m.id)} onRename={onRename} onRemove={onRemove} />
                  ))}
                </div>
              )}
            </>
          ) : (
            <pre className="report">{report}</pre>
          )}

          <div className="editor-foot" style={{ marginTop: 12 }}>
            <button className="btn ghost sm" onClick={onCopyReport}>📋 計算書コピー</button>
            <button className="btn primary sm" onClick={onExportCsv}>📊 CSV出力</button>
          </div>
        </div>
      </div>
    </aside>
  )
}

function PitchPicker({ sun, onSun, label = '勾配（屋根）' }) {
  return (
    <div style={{ marginTop: 10 }}>
      <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>{label}　係数 {Math.sqrt(1 + Math.pow((sun || 0) / 10, 2)).toFixed(4)}</span>
      <div className="cat-row" style={{ marginTop: 6 }}>
        {SUN_PRESETS.map((s) => (
          <button key={s} className={`cat-btn ${sun === s ? 'active meter' : ''}`} onClick={() => onSun(s)}>{s}寸</button>
        ))}
        <input className="input" type="number" style={{ width: 80 }} value={sun} min={0} step={0.5}
          onChange={(e) => onSun(parseFloat(e.target.value) || 0)} />
      </div>
    </div>
  )
}

function MeasureRow({ m, selected, onSelect, onRename, onRemove }) {
  const cat = CATEGORIES[m.category]
  const val = finalValue(m)
  return (
    <div className={`m-item ${selected ? 'sel' : ''}`} onClick={onSelect}>
      <span className={`chip ${m.category}`}>{cat.short}</span>
      <div className="mi-main">
        <input className="mi-name" value={m.name} onChange={(e) => onRename(m.id, e.target.value)} onClick={(e) => e.stopPropagation()} />
        <div className="mi-val">
          {fmt(val, val < 10 ? 3 : 2)} {cat.unit}
          {m.sun ? ` ・${m.sun}寸` : ''}
          {m.category === 'meter' && m.partName ? ` ・${m.partName}` : ''}
          {m.kind === 'area' && m.perimeter ? ` ・周${fmt(m.perimeter, 1)}m` : ''}
        </div>
      </div>
      <button className="x" title="削除" onClick={(e) => { e.stopPropagation(); onRemove(m.id) }}>×</button>
    </div>
  )
}
