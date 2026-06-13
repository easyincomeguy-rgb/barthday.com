// storage.js — 案件データの永続化（ブラウザ内蔵のIndexedDBを使用）
// projects ストア: 案件のメタ情報＋計測データ（軽い）
// pdfs ストア   : 立面図PDFの実体（重いので分離）

const DB_NAME = 'hiroeru-db'
const DB_VERSION = 1

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('projects')) {
        db.createObjectStore('projects', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('pdfs')) {
        db.createObjectStore('pdfs', { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx(db, store, mode) {
  return db.transaction(store, mode).objectStore(store)
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function getAllProjects() {
  const db = await openDB()
  const list = await reqToPromise(tx(db, 'projects', 'readonly').getAll())
  db.close()
  return list || []
}

export async function getProject(id) {
  const db = await openDB()
  const p = await reqToPromise(tx(db, 'projects', 'readonly').get(id))
  db.close()
  return p || null
}

export async function saveProject(project) {
  const db = await openDB()
  project.updatedAt = Date.now()
  await reqToPromise(tx(db, 'projects', 'readwrite').put(project))
  db.close()
  return project
}

export async function deleteProject(id) {
  const db = await openDB()
  await reqToPromise(tx(db, 'projects', 'readwrite').delete(id))
  await reqToPromise(tx(db, 'pdfs', 'readwrite').delete(id))
  db.close()
}

export async function savePdf(id, blob, name) {
  const db = await openDB()
  await reqToPromise(tx(db, 'pdfs', 'readwrite').put({ id, blob, name }))
  db.close()
}

export async function getPdf(id) {
  const db = await openDB()
  const rec = await reqToPromise(tx(db, 'pdfs', 'readonly').get(id))
  db.close()
  return rec || null
}

export async function deletePdf(id) {
  const db = await openDB()
  await reqToPromise(tx(db, 'pdfs', 'readwrite').delete(id))
  db.close()
}

// 案件IDの自動採番: R-YYYYMMDD-NNN
export function makeProjectId(existing) {
  const d = new Date()
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const prefix = `R-${ymd}-`
  let max = 0
  for (const p of existing) {
    if (p.id && p.id.startsWith(prefix)) {
      const n = parseInt(p.id.slice(prefix.length), 10)
      if (!isNaN(n) && n > max) max = n
    }
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`
}

// ---- バックアップ（エクスプローラ保存用）----
function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.readAsDataURL(blob)
  })
}

function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',')
  const mime = (head.match(/:(.*?);/) || [])[1] || 'application/pdf'
  const bin = atob(body)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

// 1案件をPDFごとJSON化（保存して持ち運べる完全バックアップ）
export async function exportProjectFile(project) {
  const pdf = await getPdf(project.id)
  const out = { ...project, _pdf: null }
  if (pdf && pdf.blob) {
    out._pdf = { name: pdf.name, dataUrl: await blobToDataUrl(pdf.blob) }
  }
  return out
}

export async function importProjectFile(obj) {
  const { _pdf, ...project } = obj
  await saveProject(project)
  if (_pdf && _pdf.dataUrl) {
    await savePdf(project.id, dataUrlToBlob(_pdf.dataUrl), _pdf.name)
  }
  return project
}
