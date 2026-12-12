import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { setLanguage as setViewerLanguage } from 'particle-viewer/src/i18n/locale.ts'
import { language, projectTitle, setLanguage, subscribeLanguage, t, translateLabel } from './i18n.ts'
import { viewer } from './bridge.ts'
import { createRoot } from 'react-dom/client'
import { BookOpen, ChartNoAxesColumn, Check, CheckCheck, ChevronDown, Folder, Globe, Settings2 } from 'lucide-react'
import { Dock } from './Dock.tsx'
import { Chat } from './Chat.tsx'
import { Preview } from './Preview.tsx'
import { Dialogs } from './Dialogs.tsx'
import { useExitPresence } from './presence.ts'
import { initialize, open, useWorkspace } from './workspace.ts'

function localize() {
  document.title = t('app.title')
  setViewerLanguage(language(), false)
  viewer.send({type:'language', value:language()})
}
localize()
subscribeLanguage(localize)

function LanguagePicker() {
  const [show, toggle] = useState(false)
  const present = useExitPresence(show || undefined)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const locale = language()
  useLayoutEffect(() => {
    if (!show) return
    root.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus()
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) toggle(false) }
    const hide = () => toggle(false)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('blur', hide)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('blur', hide)
    }
  }, [show])
  function close() {
    trigger.current?.focus({preventScroll:true})
    toggle(false)
  }
  return <div className="language-picker" ref={root} onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
  }} onKeyDown={e => {
    if (e.key === 'Escape') { e.preventDefault(); close() }
    if (['ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
      e.preventDefault()
      if (!show) return toggle(true)
      const choices = Array.from(root.current!.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'))
      const index = choices.indexOf(document.activeElement as HTMLButtonElement)
      choices[e.key === 'Home' ? 0 : e.key === 'End' ? choices.length-1 : (index+1)%choices.length]?.focus()
    }
  }}>
    <button ref={trigger} className="button" title={t('app.language')} aria-label={t('app.language')}
      aria-haspopup="menu" aria-expanded={show} aria-controls={show ? id : undefined} onClick={() => toggle(!show)}>
      <Globe/><span>{t(locale === 'en' ? 'app.english' : 'app.chinese')}</span><ChevronDown/>
    </button>
    {present && <div className="language-menu popover floating-surface" id={id} role="menu" aria-label={t('app.language')} inert={!show}>
      {(['zh-CN','en'] as const).map(code => <button key={code} lang={code} role="menuitemradio" tabIndex={-1}
        aria-checked={code === locale} onClick={() => { setLanguage(code); close() }}>
        {t(code === 'en' ? 'app.english' : 'app.chinese')}{code === locale && <Check/>}
      </button>)}
    </div>}
  </div>
}

function App() {
  const { project, toast, failure, saving } = useWorkspace()
  const visibleToast = useExitPresence(toast)
  return <>
    <header className="topbar">
      <div className="brand"><img src="./mark.svg" alt=""/><h1>ParticleAgent</h1></div>
      <span className="divider"/>
      <button className="project" title={t('app.workspace')} onClick={() => open('project')}><Folder/><span>{projectTitle(project)}</span><ChevronDown/></button>
      <button className={'saved' + (failure ? ' problem' : '')} onClick={() => open('versions')} title={t('app.versions')}>
        {!failure && <CheckCheck/>}{failure ? t('app.saveFailed') : saving ? t('app.saving') : t('app.saved')}</button>
      <span className="grow"/>
      <nav>
        <LanguagePicker/>
        <button onClick={() => open('skills')} className="button" title={t('app.skills')}><BookOpen/><span>{t('app.skills')}</span></button>
        <button onClick={() => open('usage')} className="button" title={t('app.usage')}><ChartNoAxesColumn/><span>{t('app.usage')}</span></button>
        <button onClick={() => open('settings')} className="button" title={t('app.models')}><Settings2/><span>{t('app.models')}</span></button>
      </nav>
    </header>
    <main><Dock chat={<Chat/>} viewer={<Preview/>}/></main>
    <Dialogs/>
    {visibleToast && <div className="toast floating-surface" role="status" inert={!toast}>{translateLabel(visibleToast)}</div>}
  </>
}

initialize().then(() => createRoot(document.getElementById('root')!).render(<App/>))
