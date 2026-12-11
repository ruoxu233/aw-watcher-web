import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFocusMonitor } from '../src/background/focusMonitor.ts'

test('recovers a missing focus event once and prefers newer native signals', async () => {
  const seen: number[] = []
  let current = Promise.resolve(1)
  const monitor = createFocusMonitor(() => current, id => seen.push(id))
  monitor.observed(1)
  await monitor.check()
  current = Promise.resolve(-1)
  await monitor.check()
  await monitor.check()
  let finish!: (id: number) => void
  current = new Promise(resolve => { finish = resolve })
  const pending = monitor.check()
  monitor.observed(2)
  finish(-1)
  await pending
  assert.deepEqual(seen, [1, -1, 2])
})
