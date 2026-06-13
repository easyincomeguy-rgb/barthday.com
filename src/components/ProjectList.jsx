import { useMemo, useRef, useState } from 'react'
import { makeProjectId, saveProject, deleteProject, exportProjectFile, importProjectFile } from '../storage.js'
import { fullName, fmtDate, fmt, computeTotals, download } from '../helpers.js'

const BLANK = { customerLast: '', customerFirst: '', customerKana: '', postalCode: '', address: '', phone: '', note: '' }

export default function ProjectList({ projects, loading, onOpen, onChanged, showToast }) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState({ key: 'updatedAt', dir: 'desc' })
  const [showNew, setShowNew] = useState(false)
  const importRef = useRef(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = projects
    if (q) {
      list = projects.filter((p) => {
        const hay = [p.id, p.customerLast, p.customerFirst, p.customerKana, p.address, p.postalCode, p.phone, p.note]
          .filter(Boolean).join(' ').toLowerCase()
        return hay.includes(q)
      })
    }
    const dir = sort.dir === 'asc' ? 1 : -1
    const val = (p) => {
      switch (sort.key) {
        case 'id': return p.id || ''
        case 'name': return (p.customerKana || `${p.customerLast}${p.customerFirst}` || '')
        case 'address': return p.address || ''
        case 'updatedAt': return p.updatedAt || 0
        default: return p.updatedAt || 0
      }
    }
    return [...list].sort((a, b) => {
      const va = val(a), vb = val(b)
      if (va < vb) return -1 * dir
      if (va > vb) return 1 * dir
      return 0
    })
  }, [projects, query, sort])

  const toggleSort = (key) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'updatedAt' ? 'desc' : 'asc' }))
  }
  const arrow = (key) => (sort.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '')

  const handleCreate = async (form) => {
    const id = makeProjectId(projects)
    const now = Date.now()
    const project = { id, ...form, createdAt: now, updatedAt: now, mode: 'pdf', measurements: [], calibration: null }
    await saveProject(project)
    setShowNew(false)
    showToast('案件を作成しました')
    onChanged()
    onOpen(id)
  }

  const handleDelete = async (e, p) => {
    e.stopPropagation()
    if (!confirm(`「${fullName(p)} 様（${p.id}）」を削除します。よろしいですか？`)) return
    await deleteProject(p.id)
    showToast('削除しました')
    onChanged()
  }

  const handleExport = async (e, p) => {
    e.stopPropagation()
    const data = await exportProjectFile(p)
    const safe = `${p.id}_${fullName(p)}`.replace(/[\\/:*?"<>|\s]+/g, '_')
    download(`${safe}.hiroeru.json`, JSON.stringify(data, null, 2), 'application/json')
    showToast('案件ファイルを書き出しました')
  }

  const handleImport = async (e) => {
    const files = Array.from(e.target.files || [])
    for (const f of files) {
      try {
        const obj = JSON.parse(await f.text())
        if (!obj.id) { obj.id = makeProjectId(projects) }
        await importProjectFile(obj)
      } catch (err) {
        showToast('読み込みに失敗したファイルがあります')
      }
    }
    e.target.value = ''
    showToast('案件を読み込みました')
    onChanged()
  }

  return (
    <>
      <header className="appbar">
        <div className="brand"><span className="logo">☀</span> ひろえる</div>
        <span className="sub">屋根・外壁 平米計算</span>
        <div className="spacer" />
        <button className="btn ghost sm" onClick={() => importRef.current?.click()}>📂 取込</button>
        <input ref={importRef} type="file" accept=".json,application/json" multiple hidden onChange={handleImport} />
        <button className="btn primary" onClick={() => setShowNew(true)}>＋ 新規案件</button>
      </header>

      <div className="container">
        <div className="list-head">
          <h1>案件一覧</h1>
          <div className="search">
            <span>🔍</span>
            <input
              placeholder="お客様名・住所・IDで検索"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && <button className="btn ghost sm" onClick={() => setQuery('')}>×</button>}
          </div>
        </div>

        {loading ? (
          <div className="empty"><div className="big">⏳</div>読み込み中…</div>
        ) : filtered.length === 0 ? (
          <div className="card empty">
            <div className="big">☀️</div>
            {projects.length === 0 ? (
              <>
                <p><b>ようこそ！</b> まだ案件がありません。</p>
                <p className="muted">「＋ 新規案件」からお客様の物件を登録し、立面図PDFを取り込んで計測を始めましょう。</p>
                <button className="btn primary" style={{ marginTop: 12 }} onClick={() => setShowNew(true)}>＋ 最初の案件を作る</button>
              </>
            ) : (
              <p className="muted">「{query}」に一致する案件はありません。</p>
            )}
          </div>
        ) : (
          <>
            <div className="card table-wrap">
              <table className="projects">
                <thead>
                  <tr>
                    <th onClick={() => toggleSort('id')}>案件ID{arrow('id')}</th>
                    <th onClick={() => toggleSort('name')}>お客様名{arrow('name')}</th>
                    <th onClick={() => toggleSort('address')}>住所{arrow('address')}</th>
                    <th>数量(概算)</th>
                    <th onClick={() => toggleSort('updatedAt')}>更新日{arrow('updatedAt')}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((p) => {
                    const t = computeTotals(p.measurements || [])
                    return (
                      <tr key={p.id} onClick={() => onOpen(p.id)}>
                        <td><span className="id">{p.id}</span></td>
                        <td>
                          <div className="name">{fullName(p)} 様</div>
                          {p.customerKana && <div className="id">{p.customerKana}</div>}
                        </td>
                        <td className="muted">{p.postalCode ? `〒${p.postalCode} ` : ''}{p.address || '—'}</td>
                        <td className="muted">屋根 {fmt(t.roofTotal, 1)}㎡ / 外壁 {fmt(t.wallNet, 1)}㎡</td>
                        <td className="muted">{fmtDate(p.updatedAt)}</td>
                        <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}>
                          <button className="btn ghost sm" title="案件ファイルを書き出す" onClick={(e) => handleExport(e, p)}>💾</button>
                          <button className="btn ghost sm danger" title="削除" onClick={(e) => handleDelete(e, p)}>🗑</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* モバイル用カード */}
            <div className="proj-cards">
              {filtered.map((p) => {
                const t = computeTotals(p.measurements || [])
                return (
                  <div key={p.id} className="card proj-card" onClick={() => onOpen(p.id)}>
                    <div className="row1">
                      <span className="nm">{fullName(p)} 様</span>
                      <span className="id">{p.id}</span>
                    </div>
                    {p.customerKana && <div className="id">{p.customerKana}</div>}
                    <div className="addr">{p.postalCode ? `〒${p.postalCode} ` : ''}{p.address || '住所未登録'}</div>
                    <div className="meta">
                      <span>屋根 {fmt(t.roofTotal, 1)}㎡</span>
                      <span>外壁 {fmt(t.wallNet, 1)}㎡</span>
                      <span>{fmtDate(p.updatedAt)}</span>
                    </div>
                    <div className="editor-foot" onClick={(e) => e.stopPropagation()} style={{ marginTop: 10 }}>
                      <button className="btn ghost sm" onClick={(e) => handleExport(e, p)}>💾 書出</button>
                      <button className="btn ghost sm danger" onClick={(e) => handleDelete(e, p)}>🗑 削除</button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {showNew && <NewProjectModal onClose={() => setShowNew(false)} onCreate={handleCreate} />}
    </>
  )
}

function NewProjectModal({ onClose, onCreate }) {
  const [form, setForm] = useState(BLANK)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const canSave = form.customerLast.trim() || form.customerFirst.trim()

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="card modal" onClick={(e) => e.stopPropagation()}>
        <h2>新規案件の登録</h2>
        <p className="desc">お客様情報を入れておくと、あとで探しやすくなります。<br />同姓同名対策に<b>下のお名前と住所</b>まで入れるのがおすすめです。</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label className="field"><span>姓</span><input className="input" value={form.customerLast} onChange={set('customerLast')} placeholder="山田" autoFocus /></label>
          <label className="field"><span>名</span><input className="input" value={form.customerFirst} onChange={set('customerFirst')} placeholder="太郎" /></label>
        </div>
        <label className="field"><span>フリガナ</span><input className="input" value={form.customerKana} onChange={set('customerKana')} placeholder="ヤマダ タロウ" /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 12 }}>
          <label className="field"><span>郵便番号</span><input className="input" value={form.postalCode} onChange={set('postalCode')} placeholder="123-4567" /></label>
          <label className="field"><span>住所</span><input className="input" value={form.address} onChange={set('address')} placeholder="東京都〇〇区…" /></label>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <label className="field"><span>電話番号</span><input className="input" value={form.phone} onChange={set('phone')} placeholder="090-…" /></label>
          <label className="field"><span>メモ</span><input className="input" value={form.note} onChange={set('note')} placeholder="屋根カバー工法 等" /></label>
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>キャンセル</button>
          <button className="btn primary" disabled={!canSave} onClick={() => onCreate(form)}>作成して計測へ →</button>
        </div>
      </div>
    </div>
  )
}
