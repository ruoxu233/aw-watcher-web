import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  namedSource,
  existingSources,
  foregroundQuery,
} from '../src/background/bucketPair.ts'

const src = namedSource('work', 'host')
const tab = { type: 'web.tab.current', hostname: 'host' }
const focus = { type: 'web.window.focus', hostname: 'host' }
test('a named tab can be resumed from another profile and can gain its first focus bucket', () => {
  assert.equal(src.tab, 'aw-watcher-web-work_host')
  assert.deepEqual(existingSources(src, { [src.tab]: tab }), [src])
  assert.deepEqual(existingSources(src, { [src.focus]: focus }), [src])
  assert.deepEqual(existingSources(src, {}), [])
  assert.throws(() => existingSources(src, { [src.tab]: focus }))
  assert.throws(() => namedSource('focus-work', 'host'))
  assert.match(foregroundQuery(src.tab, src.focus)!, /filter_period_intersect/)
  assert.equal(
    foregroundQuery(src.tab, namedSource('other', 'host').focus),
    undefined,
  )
})
test('exact old UUID pairs are selectable alongside the canonical named source', () => {
  const uuid = '5e372aa8-8214-44c2-a398-c0711844e54b'
  const legacy = {
    ...src,
    tab: 'aw-watcher-web-tab-work_' + uuid + '_host',
    focus: 'aw-watcher-web-focus-work_' + uuid + '_host',
  }
  assert.deepEqual(
    existingSources(src, {
      [src.tab]: tab,
      [legacy.tab]: tab,
      [legacy.focus]: focus,
      'aw-watcher-web-tab-work_other_host': tab,
    }),
    [src, legacy],
  )
  assert.ok(foregroundQuery(legacy.tab, legacy.focus))
})
