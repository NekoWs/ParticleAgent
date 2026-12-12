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
type LimitDraft = Partial<Record<LimitField, string>>

function readLimits(model: Model, draft?: LimitDraft): Pick<Model, LimitField> | { field: LimitField; error: string } {
  const context = draft?.context === undefined ? model.context : parseTokenLimit(draft.context)
  const output = draft?.output === undefined ? model.output : parseTokenLimit(draft.output)
  if (context === undefined) return { field: 'context', error: '请输入有效的上下文长度，例如 256K、1.5M 或 262144。' }
  if (!Number.isSafeInteger(context) || context < 512) return { field: 'context', error: '上下文长度至少为 512 个 token。' }
  if (output === undefined) return { field: 'output', error: '请输入有效的最大输出长度，例如 192K、1.5M 或 196608。' }
  if (!Number.isSafeInteger(output) || output < 1) return { field: 'output', error: '最大输出长度至少为 1 个 token。' }
  if (output >= context) return { field: 'output', error: '最大输出长度须小于上下文长度。' }
  return { context, output }
}

export function ModelSettings() {
  const { settings } = useWorkspace()
  const [data, setData] = useState(settings)
  const [limitDrafts, setLimitDrafts] = useState(() => new Map<string, LimitDraft>())
  const [invalidLimit, setInvalidLimit] = useState<{ field: LimitField; error: string }>()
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
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const request = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => request.current?.abort(), [])
  const current = data.models.find(m => m.id === data.current)
  const clearError = () => { setError(''); setInvalidLimit(undefined) }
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
    setNotice('')
    setLimitDrafts(new Map())
    const initial = local && localModel ? [defaultModel(localModel)] : []
    if (settings.local === local) update(settings)
    else update({ local, baseUrl: '', apiKey: '', current: initial[0]?.id || '', models: initial })
  }

  async function fetchList() {
    clearError()
    setBusy(true)
    setNotice('')
    const controller = request.current = new AbortController()
    try {
      const ids = await listModels(data.local ? { baseUrl: localURL, apiKey: '' } : data, controller.signal)
      if (controller.signal.aborted) return
      if (!ids.length) throw new Error('服务未返回模型，请手动添加')
      setData(d => ({ ...d, current: d.current || ids[0], models: [...d.models,
        ...ids.filter(id => !d.models.some(m => m.id === id)).map(defaultModel)] }))
      setNotice('已获取 ' + ids.length + ' 个模型')
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e))
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }

  function save() {
    try {
      if (!data.local) {
        const url = new URL(data.baseUrl)
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
      }
    } catch { return setError('请输入完整的 HTTP 或 HTTPS API 地址') }
    if (!current) return setError('请获取模型或输入模型 ID 并添加')
    const models: Model[] = []
    for (const model of data.models) {
      const limits = readLimits(model, limitDrafts.get(model.id))
      if ('error' in limits) {
        setData(d => ({ ...d, current: model.id }))
        setError('')
        return setInvalidLimit(limits)
      }
      models.push({ ...model, ...limits, alias: model.alias?.trim() })
    }
    const invalidFrames = data.models.find(m => m.vision && m.filmstripFrames !== undefined &&
      (!Number.isInteger(m.filmstripFrames) || m.filmstripFrames < 1 || m.filmstripFrames > maxFilmstripFrames))
    if (invalidFrames) return setError(invalidFrames.id + ' 的胶片条帧数应为 1–' + maxFilmstripFrames + ' 的整数')
    if (current.effort && !current.effortField.trim()) return setError('请填写思考强度对应的字段名')
    configure({ ...data, models,
      apiKey: data.apiKey.trim(), baseUrl: data.baseUrl.trim() })
  }
  return <ModalFrame title="模型设置">
    <div className="modal-scroll settings">
      {localModel !== undefined && <div className="switchrow">
        <button aria-pressed={data.local} onClick={() => switchSource(true)}>本机 .env.local</button>
        <button aria-pressed={!data.local} onClick={() => switchSource(false)}>自定义 API</button>
      </div>}
      {data.local ? <p className="hint">开发模式使用本机连接，密钥仅在开发服务器读取。</p> :
        <>
          <label>API 地址<input type="url" disabled={busy} value={data.baseUrl} placeholder="https://api.openai.com/v1"
            onChange={e => {
              const baseUrl = e.target.value
              let same = false
              try { same = new URL(data.baseUrl).origin === new URL(baseUrl).origin } catch { /* Clear key on incomplete URL. */ }
              update({ baseUrl, apiKey: same ? data.apiKey : '' })
            }} /></label>
          <label>API Key<div className="field"><input autoComplete="off" type={visible ? 'text' : 'password'} disabled={busy} value={data.apiKey} placeholder="sk-…" onChange={e => update({ apiKey: e.target.value })} />
            <Icon title={visible ? '隐藏密钥' : '显示密钥'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff/> : <Eye/>}</Icon></div></label>
          <p className="hint">浏览器直连 OpenAI 兼容接口，服务需允许跨域请求。密钥以明文保存在此浏览器，公共设备请勿保存。</p>
        </>}
      <section className="model-directory">
        <div className="model-title">
          <span>模型列表 <small>{data.models.length}</small></span>
          <button className="button" onClick={fetchList} disabled={busy || (!data.local && !data.baseUrl)}>{busy ? <LoaderCircle className="spin"/> : <RefreshCw/>}获取模型</button>
        </div>
        <div className="model-row model-labels"><span>模型 ID</span><span>模型别名</span></div>
        {!!data.models.length && <div className="model-rows" role="group" aria-label="当前模型">
          {data.models.map(m => <div key={m.id} ref={m === current ? activeRow : undefined} className="model-row" data-selected={m === current}>
            <button className="model-id" aria-pressed={m === current} title={m.id} onClick={() => update({current: m.id})}>
              <span className="model-indicator">{m === current && <Check/>}</span><span>{m.id}</span>
            </button>
            <input aria-label={m.id + ' 的模型别名'} value={m.alias ?? ''} maxLength={64} placeholder="使用原 ID" onChange={e => changeModel({alias:e.target.value}, m.id)}/>
            <Icon title={'移除 ' + m.id} onClick={() => {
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
          <input aria-label="自定义模型 ID" value={name} placeholder="输入自定义模型 ID" onChange={e => setName(e.target.value)}/>
          <input aria-label="新模型别名" value={alias} maxLength={64} placeholder="可选别名" onChange={e => setAlias(e.target.value)}/>
          <Icon title="添加模型" disabled={!name.trim()} onClick={add}><Plus/></Icon>
        </div>
        {notice && <span className="hint accent">{notice}</span>}
      </section>
      {current && <section className="model-options">
        <div className="model-target">当前模型 <strong>{current.alias?.trim() || current.id}</strong>{current.alias?.trim() && <small>{current.id}</small>}</div>
        <label className="toggle-label">
          <input type="checkbox" checked={current.vision} onChange={e => changeModel({ vision: e.target.checked })}/>
          <span className="toggle-box" aria-hidden="true"><Check/></span>
          支持图片输入和预览截图
        </label>
        <div className="token-limits">
          <div className="form-pair">
            {(['context', 'output'] as const).map(field => <label key={field}>
              {field === 'context' ? '上下文长度' : '最大输出长度'}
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
          {invalidLimit && <p id={limitError} role="alert" className="token-limit-error">{invalidLimit.error}</p>}
          <p id={limitHint} className="hint">支持纯数字和 K、M 后缀，例如 256K、192K、1.5M。1K = 1024，1M = 1048576。</p>
        </div>
        <div className="form-pair">
          <EffortInput key={current.id} value={current.effort} onChange={effort => changeModel({ effort })}/>
          <label>自定义字段名<input value={current.effortField} onChange={e => changeModel({ effortField: e.target.value })}/></label>
        </div>
        {current.vision && <div className="form-pair">
          <label>胶片条默认帧数<input type="number" min={1} max={maxFilmstripFrames} step={1}
            placeholder={String(defaultFilmstripFrames)} value={current.filmstripFrames ?? ''}
            onChange={e => changeModel({ filmstripFrames:e.target.value ? Number(e.target.value) : undefined })}/></label>
          <p className="hint">每次 1–{maxFilmstripFrames} 帧，默认 {defaultFilmstripFrames} 帧。模型可指定帧数和时间段，帧数越多图片用量越高。</p>
        </div>}
        <p className="hint">强度留空时不发送。支持自定义值、JSON 和嵌套字段，如 reasoning.effort。</p>
      </section>}
      {error && <div role="alert" className="problem">{error}</div>}
    </div>
    <footer><button className="button" onClick={() => open()}>取消</button><button className="button primary" disabled={busy} onClick={save}><Check/>保存设置</button></footer>
  </ModalFrame>
}
