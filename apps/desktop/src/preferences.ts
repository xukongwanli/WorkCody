import type { CollaborationMode, Relay, ReleaseCheck } from './bridge.ts'
import { sanitizeDisplayLabel, validateRelayInput } from './utils.ts'

export type CustomRelay = {
  name: string
  host: string
  port: number
}

export type Preferences = {
  theme: 'system' | 'light' | 'dark'
  start: 'connections' | 'new'
  direction: CollaborationMode
  refresh: '15' | '30' | '60' | 'manual'
  frequency: 'daily' | 'weekly' | 'manual'
  customRelays: CustomRelay[]
}

export const LEGACY_SETTINGS_BACKUP_KEY = 'settings.v0.1.4.backup'

const defaults: Preferences = {
  theme: 'system',
  start: 'connections',
  direction: 'send',
  refresh: '30',
  frequency: 'daily',
  customRelays: [],
}

function sanitizeCustomRelays(raw: unknown): CustomRelay[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const seen = new Set<string>()
  const result: CustomRelay[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as { name?: unknown; host?: unknown; port?: unknown }
    if (typeof candidate.host !== 'string') continue
    const portStr =
      typeof candidate.port === 'number' && Number.isInteger(candidate.port)
        ? String(candidate.port)
        : typeof candidate.port === 'string'
          ? candidate.port
          : ''
    const check = validateRelayInput(candidate.host, portStr)
    if (!check.ok) continue
    const key = `${check.relay.host}:${check.relay.port}`
    if (seen.has(key)) continue
    seen.add(key)
    const cleanName =
      typeof candidate.name === 'string'
        ? sanitizeDisplayLabel(candidate.name, 60)
        : ''
    result.push({
      name: cleanName || check.relay.host,
      host: check.relay.host,
      port: check.relay.port,
    })
    if (result.length >= 32) break
  }
  return result
}

function extractSafeLegacyBackup(raw: Record<string, unknown>): Record<string, string> {
  const backup: Record<string, string> = {}
  for (const key of ['theme', 'start', 'transport', 'direction', 'refresh', 'frequency'] as const) {
    const val = raw[key]
    if (typeof val === 'string' && val.length <= 32) {
      backup[key] = val
    }
  }
  return backup
}

export function loadPreferences(): Preferences {
  const raw = readLocal<Record<string, unknown>>('settings')
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}

  // Back up non-sensitive v0.1.4 preferences once before dropping deprecated transport setting.
  if ('transport' in data && readLocal(LEGACY_SETTINGS_BACKUP_KEY) === null) {
    saveLocal(LEGACY_SETTINGS_BACKUP_KEY, extractSafeLegacyBackup(data))
  }

  return {
    theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : defaults.theme,
    start: data.start === 'new' ? 'new' : defaults.start,
    direction:
      data.direction === 'receive' || data.direction === 'two-way'
        ? data.direction
        : defaults.direction,
    refresh:
      data.refresh === '15' || data.refresh === '60' || data.refresh === 'manual'
        ? data.refresh
        : defaults.refresh,
    frequency:
      data.frequency === 'weekly' || data.frequency === 'manual'
        ? data.frequency
        : defaults.frequency,
    customRelays: sanitizeCustomRelays(data.customRelays),
  }
}

export function savePreferences(next: Preferences): boolean {
  const current = readLocal<Record<string, unknown>>('settings')
  if (
    current &&
    typeof current === 'object' &&
    !Array.isArray(current) &&
    'transport' in current &&
    readLocal(LEGACY_SETTINGS_BACKUP_KEY) === null
  ) {
    saveLocal(LEGACY_SETTINGS_BACKUP_KEY, extractSafeLegacyBackup(current))
  }
  const clean: Preferences = {
    theme: next.theme === 'light' || next.theme === 'dark' ? next.theme : defaults.theme,
    start: next.start === 'new' ? 'new' : defaults.start,
    direction:
      next.direction === 'receive' || next.direction === 'two-way'
        ? next.direction
        : defaults.direction,
    refresh:
      next.refresh === '15' || next.refresh === '60' || next.refresh === 'manual'
        ? next.refresh
        : defaults.refresh,
    frequency:
      next.frequency === 'weekly' || next.frequency === 'manual'
        ? next.frequency
        : defaults.frequency,
    customRelays: sanitizeCustomRelays(next.customRelays),
  }
  return saveLocal('settings', clean)
}

export function upsertCustomRelay(
  current: readonly CustomRelay[],
  entry: CustomRelay,
  reservedRelays: readonly (Relay | null | undefined)[] = [],
): CustomRelay[] {
  const check = validateRelayInput(entry.host, String(entry.port))
  if (!check.ok) {
    return [...current]
  }
  const { host, port } = check.relay
  if (reservedRelays.some((r) => r && r.host === host && r.port === port)) {
    return [...current]
  }
  const cleanName = sanitizeDisplayLabel(entry.name, 60) || host
  const nextItem: CustomRelay = { name: cleanName, host, port }
  const existingIdx = current.findIndex((item) => item.host === host && item.port === port)
  if (existingIdx === -1) {
    return [...current, nextItem]
  }
  return current.map((item, idx) => (idx === existingIdx ? nextItem : item))
}

export function removeCustomRelay(
  current: readonly CustomRelay[],
  target: Relay,
): CustomRelay[] {
  return current.filter((item) => !(item.host === target.host && item.port === target.port))
}

export function readLocal<T>(key: string): T | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return JSON.parse(localStorage.getItem('workcody.' + key) ?? 'null')
  } catch {
    return null
  }
}

export function saveLocal(key: string, data: unknown): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem('workcody.' + key, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}

export type UpdateHistory = {
  attempted?: number
  skipped?: string
  remind?: { version: string; until: number }
  cached?: ReleaseCheck
}

export const day = 86400000

export function shouldCheck(
  frequency: Preferences['frequency'],
  last: number | undefined,
  now: number,
) {
  if (frequency === 'manual') return false
  return !last || now < last || now - last >= day * (frequency === 'weekly' ? 7 : 1)
}

export function shouldNotify(history: UpdateHistory, now: number) {
  const release = history.cached
  return (
    release?.status === 'available' &&
    history.skipped !== release.version &&
    (history.remind?.version !== release.version || history.remind.until <= now)
  )
}
