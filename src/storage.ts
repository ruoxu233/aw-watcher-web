import type { NamedSource } from './background/bucketPair'
import { IEvent } from 'aw-client'
import browser from 'webextension-polyfill'

function watchKey<T>(key: string, cb: (value: T) => void | Promise<void>) {
  const listener = (
    changes: browser.Storage.StorageAreaOnChangedChangesType,
  ) => {
    if (!(key in changes)) return
    cb(changes[key].newValue as T)
  }
  browser.storage.local.onChanged.addListener(listener)
  return () => browser.storage.local.onChanged.removeListener(listener)
}

type SyncStatus = { success?: boolean; date?: string }
export const getSyncStatus = (): Promise<SyncStatus> =>
  browser.storage.local
    .get(['lastSyncSuccess', 'lastSuccessfulSync'])
    .then(({ lastSyncSuccess, lastSuccessfulSync }) => ({
      success:
        lastSyncSuccess === undefined
          ? lastSyncSuccess
          : Boolean(lastSyncSuccess),
      date:
        lastSuccessfulSync === undefined
          ? lastSuccessfulSync
          : String(lastSuccessfulSync),
    }))
// Use a new key: legacy `lastSync` includes failed attempts and cannot reliably
// tell us when data last reached the server. After upgrading, the date stays
// unknown until a successful send; subsequent failures leave that date alone.
export const setSyncStatus = (lastSyncSuccess: boolean) =>
  browser.storage.local.set(
    lastSyncSuccess
      ? { lastSyncSuccess, lastSuccessfulSync: new Date().toISOString() }
      : { lastSyncSuccess },
  )
export const watchSyncSuccess = (
  cb: (success: boolean | undefined) => void | Promise<void>,
) => watchKey('lastSyncSuccess', cb)
export const watchSyncDate = (
  cb: (date: string | undefined) => void | Promise<void>,
) => watchKey('lastSuccessfulSync', cb)

type ConsentStatus = { consent?: boolean; required?: boolean }
export const getConsentStatus = async (): Promise<ConsentStatus> =>
  browser.storage.local
    .get(['consentRequired', 'consent'])
    .then(({ consent, consentRequired }) => ({
      consent: typeof consent === 'boolean' ? consent : undefined,
      required:
        typeof consentRequired === 'boolean' ? consentRequired : undefined,
    }))
export const setConsentStatus = async (status: ConsentStatus): Promise<void> =>
  browser.storage.local.set({
    consentRequired: status.required,
    consent: status.consent,
  })

type Enabled = boolean
export const getEnabled = (): Promise<Enabled> =>
  browser.storage.local.get('enabled').then((_) => Boolean(_.enabled))
export const setEnabled = (enabled: Enabled) =>
  browser.storage.local.set(
    enabled ? { enabled } : { enabled, lastPause: Date.now() },
  )

type BaseUrl = string
export const getBaseUrl = (): Promise<BaseUrl | undefined> =>
  browser.storage.local
    .get('baseUrl')
    .then((_) => _.baseUrl as string | undefined)
export const setBaseUrl = (baseUrl: BaseUrl) =>
  browser.storage.local.set({ baseUrl })

export const getTrackingOptions = async () => {
  const options = await browser.storage.local.get([
    'enabled',
    'lastPause',
    'namedSource',
  ])
  return {
    enabled: Boolean(options.enabled && options.namedSource),
    source: options.namedSource as NamedSource | undefined,
    lastPause: Number(options.lastPause ?? 0),
  }
}

export type Pulse = {
  data: IEvent['data']
  time: number
  bucket: string
  lastPause: number
}
export type PulseKey = 'lastTabPulse' | 'lastFocusPulse'
export const getPulse = async (key: PulseKey): Promise<Pulse | undefined> =>
  (await browser.storage.local.get(key))[key] as Pulse | undefined
export const setPulse = (key: PulseKey, pulse?: Pulse) =>
  pulse
    ? browser.storage.local.set({ [key]: pulse })
    : browser.storage.local.remove(key)

type StorageData = { [key: string]: any }
export const getNamedSource = async (): Promise<NamedSource | undefined> =>
  (await browser.storage.local.get('namedSource')).namedSource as
    | NamedSource
    | undefined

export const saveNamedSource = (source: NamedSource, apiKey: string) =>
  browser.storage.local.set({
    namedSource: source,
    browserName: source.name,
    hostname: source.hostname,
    apiKey,
    lastPause: Date.now(),
  })

export const getBrowserName = async (): Promise<string | undefined> =>
  (await browser.storage.local.get('browserName')).browserName as
    | string
    | undefined

type Hostname = string
export const getHostname = (): Promise<Hostname | undefined> =>
  browser.storage.local
    .get('hostname')
    .then((data: StorageData) => data.hostname as string | undefined)
export const setHostname = (hostname: Hostname) =>
  browser.storage.local.set({ hostname })

type ApiKey = string
export const getApiKey = (): Promise<ApiKey | undefined> =>
  browser.storage.local
    .get('apiKey')
    .then((data: StorageData) => data.apiKey as string | undefined)
