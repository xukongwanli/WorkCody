import { useCallback, useEffect, useRef, useState } from 'react'
import { version } from '../package.json'
import { api, type ReleaseCheck } from './bridge'
import {
  day,
  readLocal,
  saveLocal,
  shouldCheck,
  shouldNotify,
  type Preferences,
  type UpdateHistory,
} from './preferences'
import { strings } from './strings'
import { extractErrorMessage } from './utils'

const key = 'updates.' + version
function loadHistory(): UpdateHistory {
  const data = readLocal<UpdateHistory>(key)
  if (!data || typeof data !== 'object') return {}
  const r = data.cached
  if (
    r &&
    (typeof r.version !== 'string' ||
      (r.status === 'available' &&
        (typeof r.notes !== 'string' || (r.installer !== null && typeof r.installer !== 'string'))) ||
      (r.status !== 'current' && r.status !== 'available'))
  )
    return {}
  return data
}

export function useUpdates(frequency: Preferences['frequency']) {
  const [history, setHistory] = useState(loadHistory)
  const [checking, setChecking] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  const busy = useRef(false)
  const latest = useRef(history)

  const persist = useCallback((patch: Partial<UpdateHistory>) => {
    latest.current = { ...latest.current, ...patch }
    setHistory(latest.current)
    saveLocal(key, latest.current)
  }, [])

  const check = useCallback(
    async (manual: boolean) => {
      if (busy.current || (!manual && !shouldCheck(frequency, latest.current.attempted, Date.now())))
        return
      busy.current = true
      setChecking(true)
      setError('')
      persist({ attempted: Date.now() })
      try {
        const cached = await api.checkForUpdates()
        if (cached.version !== latest.current.cached?.version) setSaved('')
        persist({ cached, ...(manual ? { skipped: undefined, remind: undefined } : {}) })
      } catch (error) {
        setError(extractErrorMessage(error, strings.about.failed))
      } finally {
        setChecking(false)
        busy.current = false
      }
    },
    [frequency, persist],
  )

  useEffect(() => {
    const tick = () => {
      setNow(Date.now())
      void check(false)
    }
    const startup = window.setTimeout(tick, 500)
    const timer = window.setInterval(tick, 60000)
    return () => {
      window.clearTimeout(startup)
      window.clearInterval(timer)
    }
  }, [check])

  async function download(release: ReleaseCheck) {
    if (busy.current || release.status !== 'available' || !release.installer) return
    busy.current = true
    setDownloading(true)
    setError('')
    try {
      setSaved(await api.downloadUpdate(release.version))
      persist({ skipped: release.version })
    } catch (error) {
      setError(extractErrorMessage(error, 'Could not download this release.'))
    } finally {
      setDownloading(false)
      busy.current = false
    }
  }

  function dismiss(skip: boolean) {
    if (history.cached?.status !== 'available') return
    const version = history.cached.version
    persist(
      skip
        ? { skipped: version, remind: undefined }
        : { skipped: undefined, remind: { version, until: Date.now() + day } },
    )
  }

  return {
    history,
    checking,
    downloading,
    saved,
    error,
    check,
    download,
    dismiss,
    notify: shouldNotify(history, now),
  }
}
