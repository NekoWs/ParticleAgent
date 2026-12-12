import { useEffect, useRef } from 'react'
import { mountParticleEditor, type ParticleEditor } from 'particle-viewer/src/editor.ts'
import { Copy, ListIndentIncrease, TextWrap, X } from 'lucide-react'
import { copy, edit, flash, useWorkspace } from './workspace.ts'
import { Icon } from './ui.tsx'

export default function Code({ close }: { close(): void }) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<ParticleEditor>(undefined)
  const { project, stream } = useWorkspace()
  const { source } = project
  useEffect(() => {
    const node = mountParticleEditor(host.current!, {
      source,
      label: '粒子代码',
      placeholder: '输入 pdraw 命令…',
      onChange: edit,
      onFormat: skipped => flash(skipped ? '已跳过无法格式化的命令' : '已格式化'),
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
  return <div className="code-drawer">
    <div className="code-head">
      <span className="filename">{project.title}.mcfunction</span>
      {stream?.code && <span className="accent">正在编写…</span>}
      <span className="grow"/>
      <Icon title="格式化代码" onClick={() => editor.current?.format()}><ListIndentIncrease/></Icon>
      <Icon title="自动换行" onClick={() => editor.current?.toggleLineWrapping()}><TextWrap/></Icon>
      <Icon title="复制代码" onClick={() => copy(source)}><Copy/></Icon>
      <Icon title="关闭代码" onClick={close}><X/></Icon>
    </div>
    <div className="editor" ref={host}/>
  </div>
}
