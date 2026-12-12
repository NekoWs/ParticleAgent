import { t } from './i18n.ts'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import './effort-input.css'

const values = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh']
const menuGap = 6

interface Placement {
  dialog: HTMLDialogElement
  above: boolean
  style: CSSProperties
}

export function EffortInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const defaultLabel = t('settings.effortDefault')
  const id = useId()
  const field = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [placement, setPlacement] = useState<Placement>()
  const selected = values.indexOf(value)
  const optionId = (index: number) => id + '-option-' + index

  useLayoutEffect(() => {
    const anchor = field.current
    const dialog = anchor?.closest('dialog')
    const scroll = anchor?.closest('.modal-scroll')
    if (!open || !anchor || !dialog || !scroll) return

    const viewport = window.visualViewport
    function reposition() {
      if (!anchor || !dialog || !scroll) return
      const rect = anchor.getBoundingClientRect()
      const bounds = scroll.getBoundingClientRect()
      const modal = dialog.getBoundingClientRect()
      const top = Math.max(bounds.top, viewport?.offsetTop ?? 0)
      const bottom = Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight))
      if (rect.bottom <= top || rect.top >= bottom) {
        setOpen(false)
        return
      }
      const spaceAbove = rect.top - top - menuGap
      const spaceBelow = bottom - rect.bottom - menuGap
      if (Math.max(spaceAbove, spaceBelow) < 42) {
        setOpen(false)
        return
      }
      const menuHeight = window.matchMedia('(pointer: coarse)').matches ? 275 : 233
      const above = spaceBelow < menuHeight && spaceAbove > spaceBelow
      setPlacement({
        dialog,
        above,
        style: {
          left: rect.left - modal.left - dialog.clientLeft,
          width: Math.min(Math.max(rect.width, 168), bounds.right - rect.left - 8),
          maxHeight: above ? spaceAbove : spaceBelow,
          ...(above
            ? { bottom: modal.bottom - dialog.clientTop - rect.top + menuGap }
            : { top: rect.bottom - modal.top - dialog.clientTop + menuGap }),
        },
      })
    }

    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !anchor?.contains(event.target) && !menu.current?.contains(event.target)) setOpen(false)
    }

    reposition()
    scroll.addEventListener('scroll', reposition, { passive: true })
    window.addEventListener('resize', reposition)
    viewport?.addEventListener('resize', reposition)
    viewport?.addEventListener('scroll', reposition)
    document.addEventListener('pointerdown', closeOutside, true)
    return () => {
      scroll.removeEventListener('scroll', reposition)
      window.removeEventListener('resize', reposition)
      viewport?.removeEventListener('resize', reposition)
      viewport?.removeEventListener('scroll', reposition)
      document.removeEventListener('pointerdown', closeOutside, true)
    }
  }, [open])

  useLayoutEffect(() => {
    const list = menu.current
    const option = list?.children[active] as HTMLElement | undefined
    if (!open || !list || !option) return
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop
    const bottom = option.offsetTop + option.offsetHeight
    if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight
  }, [open, active, placement])

  function select(index: number) {
    onChange(values[index])
    setOpen(false)
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        setActive(open && active >= 0
          ? (active + direction + values.length) % values.length
          : selected >= 0 ? selected : direction === 1 ? 0 : values.length - 1)
        setOpen(true)
        break
      }
      case 'Enter':
        if (!open) break
        event.preventDefault()
        if (active >= 0) select(active)
        else setOpen(false)
        break
      case 'Escape':
        if (!open) break
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        break
    }
  }

  return <div className="effort-input">
    <label htmlFor={id}>{t('settings.effort')}</label>
    <div className="field" ref={field} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <input id={id} ref={input} type="text" role="combobox" aria-expanded={open}
        aria-controls={open && placement ? id + '-values' : undefined}
        aria-activedescendant={open && placement && active >= 0 ? optionId(active) : undefined}
        autoComplete="off" spellCheck={false} placeholder={defaultLabel} value={value}
        onClick={() => { if (!open) { setActive(selected); setOpen(true) } }}
        onChange={event => { onChange(event.target.value); setActive(-1) }}
        onKeyDown={handleKey}/>
      <button type="button" tabIndex={-1} className="icon-btn effort-trigger" aria-label={t('settings.effortPresets')}
        aria-expanded={open} aria-controls={open && placement ? id + '-values' : undefined}
        onMouseDown={event => event.preventDefault()} onClick={() => {
          input.current?.focus({ preventScroll: true })
          setActive(selected)
          setOpen(!open)
        }}><ChevronDown aria-hidden="true"/></button>
    </div>
    {placement && createPortal(
      <div id={id + '-values'} ref={menu} role="listbox" aria-label={t('settings.effortPresets')} aria-hidden={!open}
        className="popover effort-menu" data-open={open} data-above={placement.above} style={placement.style}>
        {values.map((option, index) => <div key={option} id={optionId(index)} role="option" aria-selected={selected === index}
          data-active={active === index} onMouseDown={event => event.preventDefault()}
          onMouseMove={() => setActive(index)} onClick={() => select(index)}>
          <span>{option || defaultLabel}</span>{selected === index && <Check aria-hidden="true"/>}
        </div>)}
      </div>,
      placement.dialog,
    )}
  </div>
}
