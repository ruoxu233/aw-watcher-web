import browser from 'webextension-polyfill'
import config from '../config'
import {
  lastWindow,
  sendInitialHeartbeat,
  tabActivatedListener,
  tabUpdatedListener,
  windowFocusListener,
} from './heartbeat'
import { createFocusMonitor, focusSettleMs } from './focusMonitor'
import { getClient, detectHostname, loadApiKey } from './client'
import { getIsConsentRequired, installAction } from './consent'
import {
  getConsentStatus,
  getHostname,
  getNamedSource,
  getTrackingOptions,
  setBaseUrl,
  setConsentStatus,
  setEnabled,
  setHostname,
} from '../storage'

function getConsentRequired() {
  return getIsConsentRequired(config.requireConsent, () =>
    browser.storage.managed.get('consentOfflineDataCollection'),
  )
}

async function autodetectHostname(client: ReturnType<typeof getClient>) {
  const hostname = await getHostname()
  if (hostname === undefined) {
    const detectedHostname = await detectHostname(client)
    if (detectedHostname !== undefined) {
      await setHostname(detectedHostname)
    }
  }
}

/** Init */
console.info('Starting...')

console.debug('Creating client')
const client = getClient()
const clientReady = loadApiKey(client)
  .then(() => autodetectHostname(client))
  .then(() => client)

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  const { consent } = await getConsentStatus()
  const isConsentRequired = await getConsentRequired()
  if (installAction(isConsentRequired, consent) === 'enable') {
    if (!isConsentRequired) console.info('Consent is not required')
    else if (consent) console.info('Consent required but already accepted')
    // Updates (including browser updates) must not override an explicit pause.
    // Read raw storage: getEnabled() also returns false for a missing value.
    const { enabled } = await browser.storage.local.get('enabled')
    if (reason === 'install' || enabled !== false) {
      console.debug('Enabling the extension')
      await setEnabled(true)
    }
    if (reason === 'install' && !(await getNamedSource())) {
      await browser.runtime.openOptionsPage()
    }
  } else {
    console.info('Consent is required...opening consent tab')
    await setConsentStatus({ consent, required: true })
    await browser.tabs.create({
      active: true,
      url: browser.runtime.getURL('src/consent/index.html'),
    })
  }
})

console.debug('Creating alarms and tab listeners')
browser.alarms.create(config.heartbeat.alarmName, {
  periodInMinutes: Math.floor(config.heartbeat.intervalInSeconds / 60),
})
browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === config.heartbeat.alarmName) checkFocus(true)
})
browser.tabs.onActivated.addListener(tabActivatedListener(clientReady))
browser.tabs.onUpdated.addListener(tabUpdatedListener(clientReady))
const focus = createFocusMonitor(async () => {
  const win = await lastWindow()
  return win.focused && win.id !== undefined
    ? win.id
    : browser.windows.WINDOW_ID_NONE
}, windowFocusListener(clientReady))
function checkFocus(refreshTab = false) {
  void focus
    .check(refreshTab)
    .catch((error) => console.debug('Focus check unavailable', error))
}
// Wayland may report WINDOW_ID_NONE or the old tab while a new window maps.
// Keep the immediate event for short visits, then sample the settled browser state.
let focusCheck: ReturnType<typeof setTimeout> | undefined
const reconcileFocus = () => {
  clearTimeout(focusCheck)
  focusCheck = setTimeout(() => checkFocus(true), focusSettleMs)
}
let focusTimer: ReturnType<typeof setInterval> | undefined
function monitorWhileEnabled(enabled: boolean) {
  clearInterval(focusTimer)
  focus.reset()
  if (enabled) {
    focusTimer = setInterval(() => checkFocus(), 1000)
  }
}
void getTrackingOptions().then(({ enabled }) => monitorWhileEnabled(enabled))
browser.windows.onCreated.addListener(reconcileFocus)
browser.windows.onFocusChanged.addListener((windowId) => {
  reconcileFocus()
  focus.observed(windowId)
})
browser.storage.local.onChanged.addListener(async (changes) => {
  if (changes.apiKey) await loadApiKey(client)
  if (!changes.enabled && !changes.namedSource) return
  const { enabled } = await getTrackingOptions()
  monitorWhileEnabled(enabled)
  if (enabled) checkFocus(true)
})

clientReady
  .then(() => setBaseUrl(client.baseURL))
  .then(() => sendInitialHeartbeat(client))
  .then(() => console.info('Started successfully'))
  .catch((err) => console.error('Failed to initialize extension:', err))

/**
 * Keep the service worker alive using Offscreen API to prevent Chrome's termination.
 */
let creating: Promise<void> | null = null // A global promise to avoid concurrency issues

async function setupOffscreen() {
  const _chrome = (globalThis as any).chrome
  if (typeof _chrome === 'undefined' || !_chrome.offscreen) return

  if (await _chrome.offscreen.hasDocument()) return

  try {
    if (creating) {
      await creating
    } else {
      creating = _chrome.offscreen.createDocument({
        url: 'src/offscreen.html',
        reasons: ['BLOBS'],
        justification: 'Keep service worker alive for heartbeat packets',
      })
      await creating
      creating = null
    }
  } catch (e) {
    creating = null
    console.error('Failed to create offscreen document:', e)
  }
}

browser.runtime.onMessage.addListener((message: any) => {
  if (message.type === 'KEEP_ALIVE') {
    return Promise.resolve({ status: 'ok' })
  }
  return undefined
})

// Initialize on startup and installation
browser.runtime.onStartup.addListener(setupOffscreen)
browser.runtime.onInstalled.addListener(setupOffscreen)

setupOffscreen()
