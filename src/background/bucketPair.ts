export type NamedSource = {
  name: string
  hostname: string
  tab: string
  focus: string
}
type Bucket = { type: string; hostname: string }

const web = 'aw-watcher-web-'
const focus = web + 'focus-'
const legacyTab = web + 'tab-'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function namedSource(name: string, hostname: string): NamedSource {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || /^(?:focus|tab)-/.test(name)) {
    throw new Error(
      'Use a browser name starting with a letter. The prefixes focus- and tab- are reserved.',
    )
  }
  if (!/^[a-zA-Z0-9_.-]+$/.test(hostname)) throw new Error('Enter a hostname.')
  const suffix = name + '_' + hostname
  return { name, hostname, tab: web + suffix, focus: focus + suffix }
}

// An existing installation can continue either a named bucket or an explicitly
// selected pair created by the previous UUID-based release.
export function existingSources(
  named: NamedSource,
  buckets: Record<string, Bucket>,
) {
  const pairs = [named]
  const start = named.name + '_'
  const end = '_' + named.hostname
  const suffixes = new Set<string>()
  for (const id of Object.keys(buckets)) {
    const prefix = [legacyTab, focus].find((p) => id.startsWith(p))
    if (!prefix) continue
    const suffix = id.slice(prefix.length)
    if (
      suffix.startsWith(start) &&
      suffix.endsWith(end) &&
      uuid.test(suffix.slice(start.length, -end.length))
    ) {
      suffixes.add(suffix)
    }
  }
  for (const suffix of suffixes)
    pairs.push({ ...named, tab: legacyTab + suffix, focus: focus + suffix })
  return pairs.filter((p) => {
    for (const [id, type] of [
      [p.tab, 'web.tab.current'],
      [p.focus, 'web.window.focus'],
    ]) {
      const b = buckets[id]
      if (b && (b.type !== type || b.hostname !== p.hostname)) {
        throw new Error(
          'This bucket belongs to another host or event type. Choose another name.',
        )
      }
    }
    return Boolean(buckets[p.tab] || buckets[p.focus])
  })
}

export function foregroundQuery(tab: string, focusId: string) {
  const prefix = tab.startsWith(legacyTab) ? legacyTab : web
  if (!tab.startsWith(prefix) || focusId !== focus + tab.slice(prefix.length))
    return undefined
  return [
    `tabs = query_bucket(${JSON.stringify(tab)});`,
    `focus = query_bucket(${JSON.stringify(focusId)});`,
    'RETURN = filter_period_intersect(tabs, filter_keyvals(focus, "focused", [true]));',
  ].join('\n')
}
