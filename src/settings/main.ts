import {
  existingSources,
  namedSource,
  type NamedSource,
} from '../background/bucketPair'
import { getClient } from '../background/client'
import { suggestedBrowserName } from '../background/helpers'
import {
  getApiKey,
  getBrowserName,
  getHostname,
  getNamedSource,
  saveNamedSource,
} from '../storage'

const form = document.querySelector<HTMLFormElement>('form')!
const nameField = document.querySelector<HTMLInputElement>('#browser')!
const hostField = document.querySelector<HTMLInputElement>('#hostname')!
const keyField = document.querySelector<HTMLInputElement>('#apiKey')!
const existing = document.querySelector<HTMLSelectElement>('#existing')!
const label = document.querySelector<HTMLLabelElement>('#existing-label')!
const button = document.querySelector<HTMLButtonElement>(
  'button[type="submit"]',
)!
const message = document.querySelector<HTMLElement>('#message')!

function resetChoice() {
  existing.replaceChildren()
  label.hidden = true
  button.textContent = 'Save'
  message.textContent = ''
}

function offerContinuation(choices: NamedSource[]) {
  existing.replaceChildren(...choices.map((p) => new Option(p.tab, p.tab)))
  if (choices.length > 1) {
    existing.prepend(new Option('Choose a source', ''))
    existing.value = ''
  }
  label.hidden = false
  button.textContent = 'Continue existing history'
  message.textContent =
    'This name already has history. Continue it when the previous profile has stopped recording, or choose a different name.'
}

async function save() {
  const named = namedSource(
    nameField.value.trim().toLowerCase(),
    hostField.value.trim(),
  )
  const key = keyField.value.trim()
  const client = getClient()
  client.token = key
  const buckets = await client.getBuckets()
  const choices = existingSources(named, buckets)
  const current = await getNamedSource()
  const approved = label.hidden ? current?.tab : existing.value
  let source = named
  if (choices.length) {
    const chosen = choices.find((p) => p.tab === approved)
    if (!chosen) {
      offerContinuation(choices)
      return
    }
    source = chosen
  } else if (!label.hidden) {
    resetChoice()
    message.textContent = 'This source changed. Check the name and save again.'
    return
  }
  for (const [id, type] of [
    [source.tab, 'web.tab.current'],
    [source.focus, 'web.window.focus'],
  ]) {
    if (buckets[id]) continue
    // Concurrent first-time setups must also explicitly approve a shared name.
    if ((await client.ensureBucket(id, type, source.hostname)).alreadyExist) {
      offerContinuation(existingSources(named, await client.getBuckets()))
      return
    }
  }
  await saveNamedSource(source, key)
  resetChoice()
  message.textContent = `Saved browser name: ${source.name}`
}

async function restore() {
  const [source, previousName, host, key, suggested] = await Promise.all([
    getNamedSource(),
    getBrowserName(),
    getHostname(),
    getApiKey(),
    suggestedBrowserName(),
  ])
  nameField.value = source?.name ?? ''
  nameField.placeholder = previousName || suggested
  hostField.value = source?.hostname ?? host ?? ''
  keyField.value = key ?? ''
  message.textContent = source
    ? ''
    : 'Choose a browser name to start recording.'
  button.disabled = false
}
for (const field of [nameField, hostField, keyField])
  field.addEventListener('input', resetChoice)
form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (button.disabled) return
  const inputs = [nameField, hostField, keyField, existing, button]
  inputs.forEach((input) => {
    input.disabled = true
  })
  try {
    await save()
  } catch (err) {
    message.textContent =
      err instanceof Error
        ? err.message
        : 'Unable to save. Check the ActivityWatch server and API key.'
  } finally {
    inputs.forEach((input) => {
      input.disabled = false
    })
  }
})
void restore().catch(() => {
  message.textContent = 'Unable to load settings. Reopen Settings to retry.'
})
