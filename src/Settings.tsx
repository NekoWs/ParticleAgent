import { t, translateLabel } from './i18n.ts'
import { useEffect, useId, useRef, useState } from 'react'
import { Check, Eye, EyeOff, LoaderCircle, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { listModels, type Model } from './api.ts'
import { EffortInput } from './EffortInput.tsx'
import { formatTokenLimit, parseTokenLimit } from './tokens.ts'
import { defaultFilmstripFrames, maxFilmstripFrames } from './viewer-protocol.ts'
import { defaultModel, message, type Settings } from './types.ts'
import { open, configure, localModel, localURL, useWorkspace } from './workspace.ts'
import { Icon, ModalFrame } from './ui.tsx'

type LimitField = 'context' | 'output'
type LimitError = 'settings.invalidContext' | 'settings.minimumContext' | 'settings.invalidOutput' | 'settings.minimumOutput' | 'settings.outputBelowContext'
type LimitDraft = Partial<Record<LimitField, string>>

function readLimits(model: Model, draft?: LimitDraft): Pick<Model, LimitField> | { field: LimitField; error: LimitError } {
  const context = draft?.context === undefined ? model.context : parseTokenLimit(draft.context)
  const output = draft?.output === undefined ? model.output : parseTokenLimit(draft.output)
  if (context === undefined) return { field: 'context', error: 'settings.invalidContext' }
  if (!Number.isSafeInteger(context) || context < 512) return { field: 'context', error: 'settings.minimumContext' }
  if (output === undefined) return { field: 'output', error: 'settings.invalidOutput' }
  if (!Number.isSafeInteger(output) || output < 1) return { field: 'output', error: 'settings.minimumOutput' }
  if (output >= context) return { field: 'output', error: 'settings.outputBelowContext' }
  return { context, output }
}

export function ModelSettings() {
  const { settings } = useWorkspace()
  const [data, setData] = useState(settings)
  const [limitDrafts, setLimitDrafts] = useState(() => new Map<string, LimitDraft>())
  const [invalidLimit, setInvalidLimit] = useState<{ field: LimitField; error: LimitError }>()
  const limitHint = useId()
  const limitError = useId()
  const contextInput = useRef<HTMLInputElement>(null)
  const outputInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (invalidLimit) (invalidLimit.field === 'context' ? contextInput : outputInput).current?.focus()
  }, [invalidLimit, data.current])
  const [visible, setVisible] = useState(false)
  const [name, setName] = useState('')
  const [alias, setAlias] = useState('')
  const activeRow = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = activeRow.current
    if (row?.parentElement) row.parentElement.scrollTop = row.offsetTop - row.parentElement.clientHeight / 2 + row.offsetHeight / 2
  }, [data.current])
  const [busy, setBusy] = useState(false)
  const [renderError, setError] = useState<() => string>()
  const [fetchedCount, setFetchedCount] = useState<number>()
  const request = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => request.current?.abort(), [])
  const current = data.models.find(m => m.id === data.current)
  const clearError = () => { setError(undefined); setInvalidLimit(undefined) }
  const update = (patch: Partial<Settings>) => { clearError(); setData(d => ({ ...d, ...patch })) }
  const changeModel = (patch: Partial<Model>, id = data.current) => update({ models: data.models.map(m => m.id === id ? { ...m, ...patch } : m) })

  function add() {
    const id = name.trim()
    if (!id) return
    const models = data.models.some(m => m.id === id)
      ? data.models.map(m => m.id === id && alias.trim() ? { ...m, alias: alias.trim() } : m)
      : [...data.models, { ...defaultModel(id), alias: alias.trim() }]
    update({ models, current: id })
    setName('')
    setAlias('')
  }
  function switchSource(local: boolean) {
    if (data.local === local) return
    request.current?.abort()
    setBusy(false)
    setName('')
    setAlias('')
    setFetchedCount(undefined)
    setLimitDrafts(new Map())
    const initial = local && localModel ? [defaultModel(localModel)] : []
    if (settings.local === local) update(settings)
    else update({ local, baseUrl: '', apiKey: '', current: initial[0]?.id || '', models: initial })
  }

  async function fetchList() {
    clearError()
    setBusy(true)
    setFetchedCount(undefined)
    const controller = request.current = new AbortController()
    try {
      const ids = await listModels(data.local ? { baseUrl: localURL, apiKey: '' } : data, controller.signal)
      if (controller.signal.aborted) return
      if (!ids.length) return setError(() => () => t('settings.noModelsReturned'))
      setData(d => ({ ...d, current: d.current || ids[0], models: [...d.models,
        ...ids.filter(id => !d.models.some(m => m.id === id)).map(defaultModel)] }))
      setFetchedCount(ids.length)
    } catch (e) {
      if (!controller.signal.aborted) setError(() => () => translateLabel(message(e)))
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }

  function save() {
    try {
      if (!data.local) {
        const url = new URL(data.baseUrl)
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
      }
    } catch { return setError(() => () => t('settings.invalidURL')) }
    if (!current) return setError(() => () => t('settings.missingModel'))
    const models: Model[] = []
    for (const model of data.models) {
      const limits = readLimits(model, limitDrafts.get(model.id))
      if ('error' in limits) {
        setData(d => ({ ...d, current: model.id }))
        setError(undefined)
        return setInvalidLimit(limits)
      }
      models.push({ ...model, ...limits, alias: model.alias?.trim() })
    }
    const invalidFrames = data.models.find(m => m.vision && m.filmstripFrames !== undefined &&
      (!Number.isInteger(m.filmstripFrames) || m.filmstripFrames < 1 || m.filmstripFrames > maxFilmstripFrames))
    if (invalidFrames) return setError(() => () => t('settings.invalidFrames', { id: invalidFrames.id, max: maxFilmstripFrames }))
    if (current.effort && !current.effortField.trim()) return setError(() => () => t('settings.missingEffortField'))
    configure({ ...data, models,
      apiKey: data.apiKey.trim(), baseUrl: data.baseUrl.trim() })
  }
  const error = renderError?.()
  return <ModalFrame title={t('settings.title')}>
    <div className="modal-scroll settings">
      {localModel !== undefined && <div className="switchrow">
        <button aria-pressed={data.local} onClick={() => switchSource(true)}>{t('settings.localSource')}</button>
        <button aria-pressed={!data.local} onClick={() => switchSource(false)}>{t('settings.customApi')}</button>
      </div>}
      {data.local ? <p className="hint">{t('settings.localHint')}</p> :
        <>
          <label>{t('settings.apiUrl')}<input type="url" disabled={busy} value={data.baseUrl} placeholder={t('settings.apiPlaceholder')}
            onChange={e => {
              const baseUrl = e.target.value
              let same = false
              try { same = new URL(data.baseUrl).origin === new URL(baseUrl).origin } catch { /* Clear key on incomplete URL. */ }
              update({ baseUrl, apiKey: same ? data.apiKey : '' })
            }} /></label>
          <label>{t('settings.apiKey')}<div className="field"><input autoComplete="off" type={visible ? 'text' : 'password'} disabled={busy} value={data.apiKey} placeholder={t('settings.keyPlaceholder')} onChange={e => update({ apiKey: e.target.value })} />
            <Icon title={visible ? t('settings.hideKey') : t('settings.showKey')} onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</Icon></div></label>
          <p className="hint">{t('settings.browserHint')}</p>
        </>}
      <section className="model-directory">
        <div className="model-title">
          <span>{t('settings.modelList')} <small>{data.models.length}</small></span>
          <button className="button" onClick={fetchList} disabled={busy || (!data.local && !data.baseUrl)}>{busy ? <LoaderCircle className="spin"/> : <RefreshCw/>}{t('settings.fetch')}</button>
        </div>
        <div className="model-row model-labels"><span>{t('settings.modelId')}</span><span>{t('settings.alias')}</span></div>
        {!!data.models.length && <div className="model-rows" role="group" aria-label={t('settings.currentModel')}>
          {data.models.map(m => <div key={m.id} ref={m === current ? activeRow : undefined} className="model-row" data-selected={m === current}>
            <button className="model-id" aria-pressed={m === current} title={m.id} onClick={() => update({current: m.id})}>
              <span className="model-indicator">{m === current && <Check/>}</span><span>{m.id}</span>
            </button>
            <input aria-label={t('settings.modelAlias', { id: m.id })} value={m.alias ?? ''} maxLength={64} placeholder={t('settings.useOriginalId')} onChange={e => changeModel({alias:e.target.value}, m.id)}/>
            <Icon title={t('settings.removeModel', { id: m.id })} onClick={() => {
              const models = data.models.filter(item => item !== m)
              setLimitDrafts(drafts => {
                const next = new Map(drafts)
                next.delete(m.id)
                return next
              })
              update({ models, current: m === current ? models[0]?.id || '' : data.current })
            }}><Trash2/></Icon>
          </div>)}
        </div>}
        <div className="model-row model-add" onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) add() }}>
          <input aria-label={t('settings.customModelId')} value={name} placeholder={t('settings.enterModelId')} onChange={e => setName(e.target.value)}/>
          <input aria-label={t('settings.newAlias')} value={alias} maxLength={64} placeholder={t('settings.optionalAlias')} onChange={e => setAlias(e.target.value)}/>
          <Icon title={t('settings.addModel')} disabled={!name.trim()} onClick={add}><Plus/></Icon>
        </div>
        {fetchedCount !== undefined && <span className="hint accent">{t('settings.modelsFetched', { count: fetchedCount })}</span>}
      </section>
      {current && <section className="model-options">
        <div className="model-target">{t('settings.currentModel')} <strong>{current.alias?.trim() || current.id}</strong>{current.alias?.trim() && <small>{current.id}</small>}</div>
        <label className="toggle-label">
          <input type="checkbox" checked={current.vision} onChange={e => changeModel({ vision: e.target.checked })}/>
          <span className="toggle-box" aria-hidden="true"><Check/></span>
          {t('settings.vision')}
        </label>
        <div className="token-limits">
          <div className="form-pair">
            {(['context', 'output'] as const).map(field => <label key={field}>
              {field === 'context' ? t('settings.contextLength') : t('settings.maxOutput')}
              <input type="text" autoComplete="off" spellCheck={false}
                ref={field === 'context' ? contextInput : outputInput}
                aria-invalid={invalidLimit?.field === field || undefined}
                aria-describedby={invalidLimit?.field === field ? `${limitHint} ${limitError}` : limitHint}
                value={limitDrafts.get(current.id)?.[field] ?? formatTokenLimit(current[field])}
                onChange={e => {
                  const value = e.target.value
                  clearError()
                  setLimitDrafts(drafts => new Map(drafts).set(current.id, { ...drafts.get(current.id), [field]: value }))
                }}/>
            </label>)}
          </div>
          {invalidLimit && <p id={limitError} role="alert" className="token-limit-error">{t(invalidLimit.error)}</p>}
          <p id={limitHint} className="hint">{t('settings.tokenLimitHint')}</p>
        </div>
        <div className="form-pair">
          <EffortInput key={current.id} value={current.effort} onChange={effort => changeModel({ effort })}/>
          <label>{t('settings.effortField')}<input value={current.effortField} onChange={e => changeModel({ effortField: e.target.value })}/></label>
        </div>
        {current.vision && <div className="form-pair">
          <label>{t('settings.filmstripFrames')}<input type="number" min={1} max={maxFilmstripFrames} step={1}
            placeholder={String(defaultFilmstripFrames)} value={current.filmstripFrames ?? ''}
            onChange={e => changeModel({ filmstripFrames:e.target.value ? Number(e.target.value) : undefined })}/></label>
          <p className="hint">{t('settings.filmstripHint', { max: maxFilmstripFrames, default: defaultFilmstripFrames })}</p>
        </div>}
        <p className="hint">{t('settings.effortHint')}</p>
      </section>}
      {error && <div role="alert" className="problem">{error}</div>}
    </div>
    <footer><button className="button" onClick={() => open()}>{t('settings.cancel')}</button><button className="button primary" disabled={busy} onClick={save}><Check/>{t('settings.save')}</button></footer>
  </ModalFrame>
}
