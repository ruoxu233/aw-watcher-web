// Some Wayland focus transitions change Window.focused without delivering
// onFocusChanged. Poll only the window identity; read tabs on transitions.
export function createFocusMonitor(
  read: () => Promise<number>,
  report: (id: number) => void,
) {
  let last: number | undefined
  let generation = 0
  let reading = false

  function observed(id: number) {
    generation++
    last = id
    report(id)
  }
  async function check(refreshTab = false) {
    if (reading) return
    const start = generation
    reading = true
    try {
      const id = await read()
      if (generation === start && (refreshTab || id !== last)) observed(id)
    } finally {
      reading = false
    }
  }
  function reset() {
    generation++
    last = undefined
  }
  return { observed, check, reset }
}
