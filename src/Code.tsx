import { useEffect, useRef } from 'react'
import { EditorView } from '@codemirror/view'
import { makeEditor } from 'particle-viewer/src/ui/editor.ts'
import { parseCommand } from 'particle-viewer/src/command/parse.ts'
import { Copy, ListIndentIncrease, TextWrap, X } from 'lucide-react'
import { copy, edit, flash, useWorkspace } from './workspace.ts'
import { Icon } from './ui.tsx'

export default function Code({ close }: { close(): void }) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<ReturnType<typeof makeEditor> | undefined>(undefined)
  const replacing = useRef(false)
  const { project, stream } = useWorkspace()
  const { source } = project
  useEffect(() => {
    const parent = host.current!
    const node = makeEditor(parent, source, code => { if (!replacing.current) edit(code) }, () => new Map(), n => n + ' 帧', () => false,
      skipped => flash(skipped ? '已跳过无法格式化的命令' : '已格式化'))
    node.setLanguage('粒子代码', '输入 pdraw 命令…')
    editor.current = node
    return () => {
      const el = parent.querySelector<HTMLElement>('.cm-editor')
      if (el) EditorView.findFromDOM(el)?.destroy()
    }
  }, [project.id])
  useEffect(() => {
    const node = editor.current!
    if (node.source !== source) {
      replacing.current = true
      try { node.replace(source) } finally { replacing.current = false }
    }
    const timer = setTimeout(() => {
      const parsed = parseCommand(source)
      node.highlight(parsed.spans, parsed.issue, parsed.formulas)
    }, 90)
    return () => clearTimeout(timer)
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
