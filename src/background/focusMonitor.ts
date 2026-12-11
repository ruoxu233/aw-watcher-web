// Chrome can report WINDOW_ID_NONE between two windows in the same profile.
// Native events, settled-window checks and periodic heartbeats use one state.
const noWindow = -1
export const focusSettleMs = 250

export function createFocusMonitor(
  read: () => Promise<number>,
  report: (id: number, time: number) => void,
) {
  let last: number | undefined
  let blurAt: number | undefined
  let generation = 0
  let reading = false
  let refreshPending = false

  function sample(id: number, refresh: boolean) {
    const now = Date.now()
    let time = now
    if (id === noWindow && last !== undefined && last !== noWindow) {
      blurAt ??= now
      if (now - blurAt < focusSettleMs) return
      time = blurAt
    }
    blurAt = undefined
    if (refresh || id !== last) {
      last = id
      report(id, time)
    }
  }
  function observed(id: number) {
    generation++
    sample(id, true)
  }
  async function check(refreshTab = false) {
    if (refreshTab) refreshPending = true
    if (reading) return
    const start = generation
    reading = true
    try {
      const id = await read()
      if (generation === start) {
        const refresh = refreshPending
        refreshPending = false
        sample(id, refresh)
      }
    } finally {
      reading = false
    }
  }
  function reset() {
    generation++
    last = undefined
    refreshPending = false
    blurAt = undefined
  }
  return { observed, check, reset }
}
