import { useEffect, useRef } from 'react'
import { language, t, projectTitle } from './i18n.ts'
import { mountParticleEditor, type MountedParticleEditor } from 'particle-viewer/src/editor.ts'
import { Copy, ListIndentIncrease, TextWrap, X } from 'lucide-react'
import { copy, edit, flash, useWorkspace } from './workspace.ts'
import { Icon } from './ui.tsx'

export default function Code({ close }: { close(): void }) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<MountedParticleEditor>(undefined)
  const { project, stream } = useWorkspace()
  const { source } = project
  const locale = language()
  useEffect(() => {
    const node = mountParticleEditor(host.current!, {
      source,
      label: t('editor.label'),
      placeholder: t('editor.placeholder'),
      onChange: edit,
      onFormat: skipped => flash(skipped ? t('editor.skipped') : t('editor.formatted')),
    })
    editor.current = node
    return () => {
      editor.current = undefined
      node.destroy()
    }
  }, [project.id])
  useEffect(() => {
    editor.current?.setSource(source)
  }, [project.id, source])
  useEffect(() => {
    editor.current?.setLanguage(t('editor.label'), t('editor.placeholder'))
  }, [locale])
  return <div className="code-drawer">
    <div className="code-head">
      <span className="filename">{projectTitle(project)}.mcfunction</span>
      {stream?.code && <span className="accent">{t('editor.writing')}</span>}
      <span className="grow"/>
      <Icon title={t('editor.format')} onClick={() => editor.current?.format()}><ListIndentIncrease/></Icon>
      <Icon title={t('editor.wrap')} onClick={() => editor.current?.toggleLineWrapping()}><TextWrap/></Icon>
      <Icon title={t('editor.copy')} onClick={() => copy(source)}><Copy/></Icon>
      <Icon title={t('editor.close')} onClick={close}><X/></Icon>
    </div>
    <div className="editor" ref={host}/>
  </div>
}
