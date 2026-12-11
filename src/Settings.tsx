import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Eye, EyeOff, LoaderCircle, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { listModels, type Model } from './api.ts'
import { defaultModel, message, type Settings } from './types.ts'
import { open, configure, localModel, localURL, useWorkspace } from './workspace.ts'
import { Icon, ModalFrame } from './ui.tsx'

export function ModelSettings() {
  const { settings } = useWorkspace()
  const [data, setData] = useState(settings)
  const [visible, setVisible] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const request = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => request.current?.abort(), [])
  const current = data.models.find(m => m.id === data.current)
  const update = (patch: Partial<Settings>) => { setError(''); setData(d => ({ ...d, ...patch })) }
  const changeModel = (patch: Partial<Model>) => update({ models: data.models.map(m => m === current ? { ...m, ...patch } : m) })

  function add() {
    const id = name.trim()
    if (!id) return
    update({ models: data.models.some(m => m.id === id) ? data.models : [...data.models, defaultModel(id)], current: id })
    setName('')
  }
  function switchSource(local: boolean) {
    request.current?.abort()
    setBusy(false)
    setNotice('')
    const initial = local && localModel ? [defaultModel(localModel)] : []
    if (settings.local === local) update(settings)
    else update({ local, baseUrl: '', apiKey: '', current: initial[0]?.id || '', models: initial })
  }

  async function fetchList() {
    setError('')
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
    const bad = data.models.find(m => !Number.isSafeInteger(m.context) || !Number.isSafeInteger(m.output) || m.context < 512 || m.output <= 0 || m.output >= m.context)
    if (bad) return setError(bad.id + ' 的上下文长度至少 512，输出长度须为更小的正整数')
    if (current.effort && !current.effortField.trim()) return setError('请填写思考强度对应的字段名')
    configure({ ...data, models: data.models.map(m => ({ ...m, alias: m.alias?.trim() })),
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
      <div className="form-row">
        <label className="grow">当前模型<div className="select-field"><select aria-label="当前模型" value={data.current} onChange={e => update({ current: e.target.value })}>
          {!data.models.length && <option value="">尚未选择</option>}
          {data.models.map(m => <option key={m.id} value={m.id}>{m.alias?.trim() ? m.alias.trim() + ' · ' + m.id : m.id}</option>)}
        </select><ChevronDown/></div></label>
        <button className="button" onClick={fetchList} disabled={busy || (!data.local && !data.baseUrl)}>{busy ? <LoaderCircle className="spin"/> : <RefreshCw/>}获取模型</button>
        {current && <Icon title="移除此模型" className="remove" onClick={() => {
          const models = data.models.filter(m => m !== current)
          update({ models, current: models[0]?.id || '' })
        }}><Trash2/></Icon>}
      </div>
      <div className="form-row"><input className="grow" aria-label="自定义模型 ID" value={name} placeholder="输入自定义模型 ID" onKeyDown={e => { if (e.key === 'Enter') add() }} onChange={e => setName(e.target.value)}/>
        <button className="button" disabled={!name.trim()} onClick={add}><Plus/>添加模型</button></div>
      {notice && <span className="hint accent">{notice}</span>}
      {current && <section className="model-options">
        <label>模型别名<input value={current.alias ?? ''} maxLength={64} placeholder="可选，仅影响显示，留空使用模型 ID" onChange={e => changeModel({ alias: e.target.value })}/></label>
        <label className="toggle-label"><input type="checkbox" checked={current.vision} onChange={e => changeModel({ vision: e.target.checked })}/>支持图片输入和预览截图</label>
        <div className="form-pair">
          <label>上下文长度<input type="number" min={512} value={current.context || ''} onChange={e => changeModel({ context: Number(e.target.value) })}/></label>
          <label>最大输出长度<input type="number" min={1} value={current.output || ''} onChange={e => changeModel({ output: Number(e.target.value) })}/></label>
          <label>思考强度<input list="efforts" placeholder="跟随服务默认值" value={current.effort} onChange={e => changeModel({ effort: e.target.value })}/></label>
          <datalist id="efforts">{['none','minimal','low','medium','high','xhigh'].map(x => <option key={x}>{x}</option>)}</datalist>
          <label>自定义字段名<input value={current.effortField} onChange={e => changeModel({ effortField: e.target.value })}/></label>
        </div>
        <p className="hint">强度留空时不发送。支持自定义值、JSON 和嵌套字段，如 reasoning.effort。</p>
      </section>}
      {error && <div role="alert" className="problem">{error}</div>}
    </div>
    <footer><button className="button" onClick={() => open()}>取消</button><button className="button primary" disabled={busy} onClick={save}><Check/>保存设置</button></footer>
  </ModalFrame>
}
