import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Copy, Download, ImagePlus, Upload } from 'lucide-react'
import { localize, t as viewerText } from 'particle-viewer/src/i18n/locale.ts'
import { bindOutputSize, outputSizeControls, type OutputSize } from 'particle-viewer/src/ui/output-size.ts'
import { writeShareImageToClipboard } from 'particle-viewer/src/ui/share-clipboard.ts'
import { downloadBlob } from 'particle-viewer/src/ui/share-image.ts'
import { shareImageSize } from 'particle-viewer/src/ui/share-visual-code.ts'
import { viewer } from './bridge.ts'
import { t } from './i18n.ts'
import { message } from './types.ts'
import { ModalActive, ModalFrame } from './ui.tsx'
import type { ShareImage } from './viewer-protocol.ts'
import { importProjectFile, useWorkspace } from './workspace.ts'

export function ImportFile({ imageOnly = false }: { imageOnly?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { importError } = useWorkspace()
  return <>
    <button className="button" onClick={() => input.current?.click()}>
      {imageOnly ? <ImagePlus/> : <Upload/>}{t(imageOnly ? 'preview.import' : 'dialogs.importSource')}
    </button>
    <input ref={input} type="file" hidden accept={(imageOnly ? '' : '.mcfunction,.txt,') + '.png,.jpg,.jpeg,.webp'} onChange={e => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) void importProjectFile(file, imageOnly)
    }}/>
    {importError && <p className="hint" role="alert">{importError}</p>}
  </>
}

function ShareSize({ onChange }: { onChange(size?: OutputSize): void }) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = host.current!
    root.innerHTML = outputSizeControls('share')
    localize(root)
    const sizes = bindOutputSize(root.closest('dialog')!, 'share', {
      automatic: () => shareImageSize(viewer.aspect),
      onChange: () => onChange(sizes.read()),
    })
    sizes.refresh()
    onChange(sizes.read())
    return () => root.replaceChildren()
  }, [onChange])
  return <div ref={host}/>
}

function ShareResult({ version, size, visual }: { version: number; size: OutputSize; visual: boolean }) {
  const [image, setImage] = useState<ShareImage & { url: string }>()
  const [status, setStatus] = useState(() => viewerText('share.imagePreparing'))
  const [copying, setCopying] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    const timer = window.setTimeout(async () => {
      try {
        const result = await viewer.share(version, size, visual, controller.signal)
        if (controller.signal.aborted) return
        url = URL.createObjectURL(result.blob)
        setImage({ ...result, url })
        setStatus('')
      } catch (error) {
        if (!controller.signal.aborted) setStatus(message(error))
      }
    }, 160)
    return () => {
      clearTimeout(timer)
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [version, size.width, size.height, visual])

  async function copy() {
    if (!image) return
    setCopying(true)
    try {
      await writeShareImageToClipboard(image.blob)
      setStatus(viewerText('share.imageCopied'))
    } catch {
      setStatus(viewerText('share.imageCopyFallback'))
    } finally { setCopying(false) }
  }
  return <>
    {image && <>
      <img src={image.url} alt={viewerText('share.imagePreview')}/>
      <small>{viewerText('outputSize.actual', { width: image.width, height: image.height })}</small>
    </>}
    {image?.omittedVisualCode && <p className="hint">{viewerText('share.visualCodeTooLarge')}</p>}
    {status && <p className="hint" role="status">{status}</p>}
    <div className="share-actions">
      <button className="button" disabled={!image || copying} onClick={copy}><Copy/>{viewerText('share.imageCopy')}</button>
      <button className="button primary" disabled={!image} onClick={e => {
        if (!image) return
        downloadBlob(e.currentTarget.closest('dialog')!, image.blob, 'particle-viewer-share.png')
        setStatus(viewerText('share.imageSaved'))
      }}><Download/>{viewerText('share.png')}</button>
    </div>
  </>
}

export function ShareDialog() {
  const { project } = useWorkspace()
  const active = useContext(ModalActive)
  const version = useSyncExternalStore(viewer.subscribe, () => viewer.shareVersion(project.source))
  const [size, setSize] = useState<OutputSize>()
  const [visual, setVisual] = useState(false)
  return <ModalFrame title={t('preview.share')}>
    <div className="modal-scroll share-panel">
      <ImportFile imageOnly/>
      <p className="hint">{t('preview.shareHint')}</p>
      {project.source.trim() ? <>
        <ShareSize onChange={setSize}/>
        <label className="share-border"><input type="checkbox" checked={visual} onChange={e => setVisual(e.target.checked)}/>
          {viewerText('share.visualCode')}</label>
        {!version ? <p className="hint">{viewerText('share.imageUnavailable')}</p> :
          active && size && <ShareResult key={[version, size.width, size.height, visual].join('-')} version={version} size={size} visual={visual}/>}
      </> : <p className="hint">{t('preview.shareEmpty')}</p>}
    </div>
  </ModalFrame>
}
