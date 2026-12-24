import type { ReleaseCheck } from './bridge'

export type Preferences = {
  theme: 'system' | 'light' | 'dark'
  start: 'connections' | 'new'
  transport: 'direct' | 'stcp'
  direction: 'send' | 'receive'
  refresh: '15' | '30' | '60' | 'manual'
  frequency: 'daily' | 'weekly' | 'manual'
}

const defaults: Preferences = {
  theme: 'system',
  start: 'connections',
  transport: 'direct',
  direction: 'send',
  refresh: '30',
  frequency: 'daily',
}

export function loadPreferences(): Preferences {
  const data = readLocal<Partial<Preferences>>('settings') ?? {}
  return {
    theme: data.theme === 'light' || data.theme === 'dark' ? data.theme : defaults.theme,
    start: data.start === 'new' ? 'new' : defaults.start,
    transport: data.transport === 'stcp' ? 'stcp' : defaults.transport,
    direction: data.direction === 'receive' ? 'receive' : defaults.direction,
    refresh:
      data.refresh === '15' || data.refresh === '60' || data.refresh === 'manual'
        ? data.refresh
        : defaults.refresh,
    frequency:
      data.frequency === 'weekly' || data.frequency === 'manual' ? data.frequency : defaults.frequency,
  }
}

export function readLocal<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem('workcody.' + key) ?? 'null')
  } catch {
    return null
  }
}

export function saveLocal(key: string, data: unknown) {
  try {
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

export function shouldCheck(frequency: Preferences['frequency'], last: number | undefined, now: number) {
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
