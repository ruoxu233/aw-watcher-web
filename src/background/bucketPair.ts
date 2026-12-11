const tabPrefix = 'aw-watcher-web-tab-'
const focusPrefix = 'aw-watcher-web-focus-'

export function bucketPair(
  browser: string,
  instance: string,
  hostname?: string,
) {
  const source = hostname
    ? `${browser}_${instance}_${hostname}`
    : `${browser}_${instance}`
  return { tab: tabPrefix + source, focus: focusPrefix + source }
}

export function foregroundQuery(tab: string, focus: string) {
  if (
    !tab.startsWith(tabPrefix) ||
    focus !== focusPrefix + tab.slice(tabPrefix.length)
  )
    return undefined
  return [
    `tabs = query_bucket(${JSON.stringify(tab)});`,
    `focus = query_bucket(${JSON.stringify(focus)});`,
    'RETURN = filter_period_intersect(tabs, filter_keyvals(focus, "focused", [true]));',
  ].join('\n')
}
