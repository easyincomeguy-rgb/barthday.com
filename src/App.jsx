import { useEffect, useState, useCallback } from 'react'
import ProjectList from './components/ProjectList.jsx'
import Editor from './components/Editor.jsx'
import { getAllProjects, getProject } from './storage.js'

export default function App() {
  const [route, setRoute] = useState({ name: 'list' }) // {name:'list'} | {name:'editor', id}
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState(null)

  const refresh = useCallback(async () => {
    const list = await getAllProjects()
    list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    setProjects(list)
    setLoading(false)
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const showToast = useCallback((msg) => {
    setToast(msg)
    window.clearTimeout(showToast._t)
    showToast._t = window.setTimeout(() => setToast(null), 2200)
  }, [])

  const openEditor = (id) => setRoute({ name: 'editor', id })
  const backToList = () => { setRoute({ name: 'list' }); refresh() }

  return (
    <div className="app">
      {route.name === 'list' && (
        <ProjectList
          projects={projects}
          loading={loading}
          onOpen={openEditor}
          onChanged={refresh}
          showToast={showToast}
        />
      )}
      {route.name === 'editor' && (
        <Editor
          projectId={route.id}
          onBack={backToList}
          showToast={showToast}
          loadProject={getProject}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
