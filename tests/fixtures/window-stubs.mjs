export const STUB_BROWSER = `
export const state = { tabs: [], activeTabId: undefined, windowId: 1, focused: true }
const browser = {
  windows: {
    WINDOW_ID_NONE: -1,
    getLastFocused: async () => {
      if (state.windowId === undefined) throw new Error('No current window')
      return { id: state.windowId, focused: state.focused }
    },
    getAll: async () => state.windowId === undefined ? [] : [{ id: state.windowId }],
  },
  tabs: {
    get: async (id) => {
      const tab = state.tabs.find((t) => t.id === id)
      if (!tab) throw new Error('No tab with id ' + id)
      return tab
    },
    query: async (query = {}) =>
      query.active
        ? state.tabs.filter(t => (t.windowId === (query.windowId ?? state.windowId)) && (t.id === state.activeTabId || t.selectedForWindow))
        : [...state.tabs],
  },
  runtime: { getURL: (path) => path },
  notifications: { create: () => {} },
}
export default browser
`

export const STUB_STORAGE = `
export const state = {
  enabled: true,
}
export const getTrackingOptions = async () => ({
  source: { tab: 'bucket', focus: 'focus-bucket' }, enabled: state.enabled, lastPause: state.lastPause ?? 0,
})
export const getPulse = async key => state[key]
export const setPulse = async (key, pulse) => { state[key] = pulse }
`
