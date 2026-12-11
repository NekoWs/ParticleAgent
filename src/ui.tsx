import { useEffect, useRef, type ReactNode, type ComponentProps } from 'react'
import { X } from 'lucide-react'
import { open } from './workspace.ts'

export function Icon({ title, children, className = '', ...props }: ComponentProps<'button'> & { title: string }) {
  return <button type="button" className={'icon-btn ' + className} title={title} aria-label={title} {...props}>{children}</button>
}

export function ModalFrame({ title, children, wide }: { title: ReactNode; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className={wide ? 'wide' : ''} aria-labelledby="dialog-title" onCancel={() => open()}
    onClick={e => { if (e.target === dialog.current) open() }}>
    <div className="modal-inner">
      <div className="modal-head"><h2 id="dialog-title">{title}</h2><Icon title="关闭" onClick={() => open()}><X /></Icon></div>
      {children}
    </div>
  </dialog>
}

export function timestamp(at: number) {
  return new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

export const number = (n: number) => n.toLocaleString('en-US')
