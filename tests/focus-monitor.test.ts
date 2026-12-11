import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFocusMonitor, focusSettleMs } from '../src/background/focusMonitor.ts'

test('cancels intermediate blur between windows and preserves a real loss timestamp', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const seen: number[][] = []
  let current = Promise.resolve(1)
  const monitor = createFocusMonitor(() => current, (id, time) => seen.push([id, time]))
  monitor.observed(1)
  monitor.observed(-1)
  t.mock.timers.setTime(1010)
  monitor.observed(2)
  t.mock.timers.setTime(1400)
  current = Promise.resolve(-1)
  await monitor.check()
  t.mock.timers.setTime(1400 + focusSettleMs)
  await monitor.check()
  await monitor.check()
  let finish!: (id: number) => void
  current = new Promise(resolve => { finish = resolve })
  const pending = monitor.check()
  monitor.observed(2)
  finish(-1)
  await pending
  assert.deepEqual(seen, [[1, 1000], [2, 1010], [-1, 1400], [2, 1400 + focusSettleMs]])
})

test('a scheduled heartbeat refreshes the window even when a poll is in flight', async () => {
  const seen: number[] = []
  let finish!: (id: number) => void
  const reading = new Promise<number>(resolve => { finish = resolve })
  const monitor = createFocusMonitor(() => reading, id => seen.push(id))
  monitor.observed(1)
  const pending = monitor.check()
  await monitor.check(true)
  finish(1)
  await pending
  assert.deepEqual(seen, [1, 1])
})
