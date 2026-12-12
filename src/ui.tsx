import { t, language } from './i18n.ts'
import { createContext, useContext, useId, useLayoutEffect, useRef, type ReactNode, type ComponentProps } from 'react'
import { X } from 'lucide-react'
import { open } from './workspace.ts'

export function Icon({ title, children, className = '', ...props }: ComponentProps<'button'> & { title: string }) {
  return <button type="button" className={'icon-btn ' + className} title={title} aria-label={title} {...props}>{children}</button>
}

export const ModalActive = createContext(true)

export function ModalFrame({ title, children, wide }: { title: ReactNode; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const active = useContext(ModalActive)
  useLayoutEffect(() => {
    if (!active) return
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [active])
  return <dialog ref={dialog} className={wide ? 'wide' : undefined} aria-labelledby={titleId} inert={!active}
    onCancel={e => { e.preventDefault(); if (active) open() }}
    onClick={e => { if (active && e.target === dialog.current) open() }}>
    <div className="modal-inner">
      <div className="modal-head"><h2 id={titleId}>{title}</h2><Icon title={t('dialogs.close')} onClick={() => open()}><X /></Icon></div>
      {children}
    </div>
  </dialog>
}

export function timestamp(at: number) {
  return new Date(at).toLocaleString(language(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

export const number = (n: number) => n.toLocaleString(language())
