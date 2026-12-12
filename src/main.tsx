import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import { createRoot } from 'react-dom/client'
import { BookOpen, ChartNoAxesColumn, CheckCheck, ChevronDown, Folder, Settings2 } from 'lucide-react'
import { Dock } from './Dock.tsx'
import { Chat } from './Chat.tsx'
import { Preview } from './Preview.tsx'
import { Dialogs } from './Dialogs.tsx'
import { useExitPresence } from './presence.ts'
import { initialize, open, useWorkspace } from './workspace.ts'

function App() {
  const { project, toast, failure, saving } = useWorkspace()
  const visibleToast = useExitPresence(toast)
  return <>
    <header className="topbar">
      <div className="brand"><img src="./mark.svg" alt=""/><h1>ParticleAgent</h1></div>
      <span className="divider"/>
      <button className="project" title="工作区菜单" onClick={() => open('project')}><Folder/><span>{project.title}</span><ChevronDown/></button>
      <button className={'saved' + (failure ? ' problem' : '')} onClick={() => open('versions')} title="版本记录">
        {!failure && <CheckCheck/>}{failure ? '保存失败' : saving ? '保存中' : '已保存'}</button>
      <span className="grow"/>
      <nav>
        <button onClick={() => open('skills')} className="button" title="技能库"><BookOpen/><span>技能库</span></button>
        <button onClick={() => open('usage')} className="button" title="用量统计"><ChartNoAxesColumn/><span>用量统计</span></button>
        <button onClick={() => open('settings')} className="button" title="模型设置"><Settings2/><span>模型设置</span></button>
      </nav>
    </header>
    <main><Dock chat={<Chat/>} viewer={<Preview/>}/></main>
    <Dialogs/>
    {visibleToast && <div className="toast floating-surface" role="status" inert={!toast}>{visibleToast}</div>}
  </>
}

initialize().then(() => createRoot(document.getElementById('root')!).render(<App/>))
