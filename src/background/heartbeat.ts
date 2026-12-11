import browser from 'webextension-polyfill'
import { getTabGroup } from './helpers'
import config from '../config'
import { AWClient, IEvent } from 'aw-client'
import { getBucketId, sendHeartbeat } from './client'
import {
  getTrackingOptions,
  getFocusBucketId,
  getPulse,
  setPulse,
  type PulseKey,
  getProfileName,
} from '../storage'
import deepEqual from 'deep-equal'
import * as punycode from 'punycode.js'

function decodeURL(url: string): string {
  try {
    const parsed = new URL(url)
    if (!parsed.hostname.includes('xn--')) {
      return url
    }

    // Do not assign parsed.hostname — the setter converts Unicode back to
    // punycode. Rebuild from parsed parts so userinfo is never mistaken
    // for the hostname.
    const decodedHost = punycode.toUnicode(parsed.hostname)
    const userinfo =
      parsed.username === ''
        ? ''
        : `${parsed.username}${
            parsed.password === '' ? '' : `:${parsed.password}`
          }@`
    const port = parsed.port === '' ? '' : `:${parsed.port}`
    return `${parsed.protocol}//${userinfo}${decodedHost}${port}${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch (e) {
    console.error('Error decoding URL:', e)
    return url
  }
}

// Chromium adds groupId to Tab objects, but webextension-polyfill's types omit it.
type TabWithGroup = browser.Tabs.Tab & { groupId?: number }

// Chromium tab group id; -1 or undefined when the tab is not in a group.
type HeartbeatTab = Pick<
  browser.Tabs.Tab,
  'url' | 'title' | 'audible' | 'incognito' | 'windowId'
> & { groupId?: number }

async function tabData(tab: HeartbeatTab, tabCount: number) {
  if (!tab.url || !tab.title) return undefined
  const { url, title, audible, incognito, groupId } = tab
  const data: IEvent['data'] = {
    url: decodeURL(url),
    title,
    audible: audible ?? false,
    incognito,
    tabCount: tabCount,
  }
  // Only set for users who named their profile, so the default case adds
  // nothing to event size.
  const profile = await getProfileName()
  if (profile) data.profile = profile
  // Likewise only set when the tab is in a Chromium tab group. Runs inside the
  // heartbeat queue, so the lookup cannot reorder sends.
  const group = await getTabGroup(groupId)
  if (group) {
    data.tab_group = group.title
    data.tab_group_color = group.color
  }
  return data
}

function snapshotTab(tab: TabWithGroup): HeartbeatTab {
  return {
    windowId: tab.windowId,
    url: tab.url,
    title: tab.title,
    audible: tab.audible,
    incognito: tab.incognito,
    groupId: tab.groupId,
  }
}

type Client = AWClient | Promise<AWClient>
type WindowState = { id?: number; focused: boolean }
type Observation = { focused: boolean; tab?: HeartbeatTab; tabCount: number }
type SelectedTab = { windowId?: number; tab: Promise<HeartbeatTab | undefined> }

async function observe(
  window: Promise<WindowState>,
  selection?: SelectedTab,
): Promise<Observation | undefined> {
  const [win, tab, count] = await Promise.all([
    window,
    selection
      ? selection.tab
      : browser.tabs
          .query({ active: true, lastFocusedWindow: true })
          .then(([tab]) => tab && snapshotTab(tab)),
    browser.tabs.query({}).then((tabs) => tabs.length),
  ])
  // A tab event may belong to another window whose selected tab changed in the background.
  const sourceWindow = selection?.windowId ?? tab?.windowId
  if (sourceWindow !== undefined && sourceWindow !== win.id) return undefined
  return { focused: win.focused, tab, tabCount: count }
}

const pulseTime = config.heartbeat.intervalInSeconds + 20
async function writePulse(
  client: AWClient,
  key: PulseKey,
  bucket: string,
  type: string,
  observedAt: number,
  data: IEvent['data'] | undefined,
  lastPause: number,
) {
  const previous = await getPulse(key)
  const continuous =
    previous &&
    previous.bucket === bucket &&
    previous.lastPause === lastPause &&
    Math.abs(observedAt - previous.time) <= pulseTime * 1000
  const changed = previous && !deepEqual(previous.data, data)
  // Chromium can emit blur and focus in one millisecond. AW orders by start time,
  // so tied timestamps can make its latest-event query return the older state.
  const time = continuous
    ? Math.max(observedAt, previous.time + (changed ? 1 : 0))
    : observedAt
  if (continuous && changed) {
    await sendHeartbeat(
      client,
      bucket,
      new Date(Math.max(previous.time, time - 1)),
      previous.data,
      pulseTime,
      type,
    )
  }
  if (!data) {
    if (previous) await setPulse(key)
    return
  }
  // A zero tolerance starts a fresh interval even when the same URL returns after a blur.
  const ok = await sendHeartbeat(
    client,
    bucket,
    new Date(time),
    data,
    continuous ? pulseTime : 0,
    type,
  )
  await setPulse(key, ok ? { bucket, data, time, lastPause } : undefined)
}

let queue: Promise<void> = Promise.resolve()
function record(client: Client, observation: Promise<Observation | undefined>) {
  const time = Date.now()
  // Capture the window, tab and consent at event time; serialize writes during retries.
  const input = Promise.all([observation, getTrackingOptions(), client])
  input.catch(() => undefined)
  const next = queue.then(async () => {
    const [sample, options, aw] = await input
    if (!sample || !options.enabled) return
    const current = await getTrackingOptions()
    if (!current.enabled || options.lastPause !== current.lastPause) return
    const { focused, tab, tabCount } = sample
    const focusData: IEvent['data'] = { focused }
    if (focused && tab?.url) focusData.url = decodeURL(tab.url)
    await writePulse(
      aw,
      'lastFocusPulse',
      await getFocusBucketId(),
      'web.window.focus',
      time,
      focusData,
      options.lastPause,
    )
    if (tab || options.onlyWhenFocused || focused) {
      const data =
        tab && (focused || !options.onlyWhenFocused)
          ? await tabData(tab, tabCount)
          : undefined
      await writePulse(
        aw,
        'lastTabPulse',
        await getBucketId(),
        'web.tab.current',
        time,
        data,
        options.lastPause,
      )
    }
  })
  queue = next.catch((error) =>
    console.warn('Window observation failed', error),
  )
  return queue
}

const lastWindow = () => browser.windows.getLastFocused()

export const sendInitialHeartbeat = (client: Client) =>
  record(client, observe(lastWindow()))

export const heartbeatAlarmListener =
  (client: Client) => (alarm: browser.Alarms.Alarm) => {
    if (alarm.name !== config.heartbeat.alarmName) return
    return sendInitialHeartbeat(client)
  }

export const windowFocusListener = (client: Client) => (windowId: number) => {
  if (windowId === browser.windows.WINDOW_ID_NONE) {
    return record(client, Promise.resolve({ focused: false, tabCount: 0 }))
  }
  // Use the window identified by this event, even if focus moves again before delivery.
  const tab = browser.tabs
    .query({ active: true, windowId })
    .then(([tab]) => tab && snapshotTab(tab))
  return record(
    client,
    observe(Promise.resolve({ id: windowId, focused: true }), {
      windowId,
      tab,
    }),
  )
}

export const tabActivatedListener =
  (client: Client) => (info: browser.Tabs.OnActivatedActiveInfoType) =>
    record(
      client,
      observe(lastWindow(), {
        windowId: info.windowId,
        tab: browser.tabs.get(info.tabId).then(snapshotTab),
      }),
    )

export const tabUpdatedListener =
  (client: Client) =>
  (
    _tabId: number,
    change: browser.Tabs.OnUpdatedChangeInfoType & { groupId?: number },
    tab: browser.Tabs.Tab,
  ) => {
    if (
      !tab.active ||
      (change.url === undefined &&
        change.title === undefined &&
        change.groupId === undefined)
    )
      return
    return record(
      client,
      observe(lastWindow(), {
        windowId: tab.windowId,
        tab: Promise.resolve(snapshotTab(tab)),
      }),
    )
  }
