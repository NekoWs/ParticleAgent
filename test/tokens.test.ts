import test from 'node:test'
import assert from 'node:assert/strict'
import { compactTokens, formatTokenLimit, parseTokenLimit } from '../src/tokens.ts'
import { defaultModel, restoreSettings } from '../src/types.ts'

test('model limits default to 256K / 192K, with vision on, without replacing saved values', () => {
  const model = defaultModel('example')
  assert.equal(model.vision, true)
  assert.equal(model.context, 262144)
  assert.equal(model.output, 196608)
  const old = { ...model, vision:false, context:128000, output:8192 }
  const settings = restoreSettings({ models:[old], current:old.id, baseUrl:'', apiKey:'', local:false })
  assert.deepEqual(settings.models[0], old)
})

test('model settings accept raw token counts and decimal K/M, reject typos and round-trip integers', () => {
  for (const [label, value] of [['256K',262144], [' 192 k ',196608], ['1.5M',1572864], ['.5m',524288], ['8192',8192]] as const)
    assert.equal(parseTokenLimit(label), value)
  for (const label of ['','0','-1','123.5','NaN','3E6','0x30','1.2.3k','96KB','1KM','4 096','9007199254740992'])
    assert.equal(parseTokenLimit(label), undefined)
  for (const value of [1, 1024, 1048576, 1572864, 1000000, 128000, 196608, 262144, 2502657, Number.MAX_SAFE_INTEGER])
    assert.equal(parseTokenLimit(formatTokenLimit(value)), value)
  assert.equal(formatTokenLimit(196608),'192K')
  assert.equal(formatTokenLimit(262144),'256K')
  assert.equal(formatTokenLimit(1572864),'1.5M')
})

test('usage totals abbreviate decimal thousands and millions', () => {
  assert.deepEqual([0, 999, 1000, 1350, 10237, 999949, 999950, 1000000, 2360000].map(compactTokens),
    ['0','999','1K','1.4K','10.2K','999.9K','1M','1M','2.4M'])
})
