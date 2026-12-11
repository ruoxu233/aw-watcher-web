import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bucketPair, foregroundQuery } from '../src/background/bucketPair.ts'

test('two profiles with the same browser and host have disjoint, queryable pairs', () => {
  const a = bucketPair('work', 'instance-a', 'host')
  const b = bucketPair('work', 'instance-b', 'host')
  assert.equal(new Set([a.tab, a.focus, b.tab, b.focus]).size, 4)
  assert.equal(foregroundQuery(a.tab, b.focus), undefined)
  assert.equal(foregroundQuery('aw-watcher-web-work_host', 'aw-watcher-web-focus_instance-a'), undefined)
  assert.equal(foregroundQuery(a.tab, a.focus), [
    'tabs = query_bucket("aw-watcher-web-tab-work_instance-a_host");',
    'focus = query_bucket("aw-watcher-web-focus-work_instance-a_host");',
    'RETURN = filter_period_intersect(tabs, filter_keyvals(focus, "focused", [true]));',
  ].join('\n'))
})
