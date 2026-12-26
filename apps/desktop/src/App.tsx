import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Monitor,
  Moon,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react'
import {
  api,
  type GuestAction,
  type LinkedEnvironment,
  type LinkInput,
  type Relay,
  type Snapshot,
  type Tunnel,
  type TunnelInput,
  type VerifiedTunnel,
} from './bridge.ts'
import { AboutWorkCody } from './components/AboutWorkCody'
import { BrandMark } from './components/BrandMark'
import { ConfirmDialog } from './components/ConfirmDialog'
import { ConnectionsPane } from './components/ConnectionsPane'
import {
  resolveGuestState,
  type VerificationRecord,
} from './components/connectionWizard.ts'
import {
  NewConnectionPane,
  type NewConnectionPreset,
} from './components/NewConnectionPane'
import { ProfileEditor, type ProfileAction } from './components/Profiles'
import { ReadinessSidebar } from './components/ReadinessSidebar'
import {
  loadPreferences,
  removeCustomRelay,
  savePreferences,
  upsertCustomRelay,
  type CustomRelay,
  type Preferences,
} from './preferences.ts'
import { strings } from './strings.ts'
import { extractErrorMessage } from './utils.ts'

type ActiveTab = 'connections' | 'new'

interface BannerMessage {
  kind: 'success' | 'error'
  text: string
}

interface PendingStopRequest {
  tunnels: Tunnel[]
  label: string
}

export function App() {
  const [preferences, setPreferences] = useState(loadPreferences)
  const [storageError, setStorageError] = useState(false)
  const { theme } = preferences

  const change = useCallback((patch: Partial<Preferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch }
      setStorageError(!savePreferences(next))
      return next
    })
  }, [])

  const setTheme = (nextTheme: Preferences['theme']) => change({ theme: nextTheme })
  const [activeTab, setActiveTab] = useState<ActiveTab>(preferences.start)
  const [profileAction, setProfileAction] = useState<ProfileAction | null>(null)
  const [preset, setPreset] = useState<NewConnectionPreset | null>(null)

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [snapshotAtMs, setSnapshotAtMs] = useState<number>(() => performance.now())
  const [nowMs, setNowMs] = useState<number>(() => performance.now())
  const [initialLoading, setInitialLoading] = useState(true)
  const [snapshotError, setSnapshotError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [openingT3, setOpeningT3] = useState(false)
  const [banner, setBanner] = useState<BannerMessage | null>(null)

  // Live verify_tunnel results keyed by running send tunnel.id
  const [verifications, setVerifications] = useState<Record<string, VerificationRecord>>({})

  // Guest 30m and 5m manual renewal reminder tracking (keyed by `${expiresAt}:${level}`)
  const [guestReminder, setGuestReminder] = useState<{
    key: string
    level: '30m' | '5m'
  } | null>(null)
  const shownReminderKeysRef = useRef<Set<string>>(new Set())
  const [remindingRenewBusy, setRemindingRenewBusy] = useState(false)

  // Destructive confirmation modals
  const [pendingUnlink, setPendingUnlink] = useState<LinkedEnvironment | null>(null)
  const [unlinkBusy, setUnlinkBusy] = useState(false)
  const [unlinkError, setUnlinkError] = useState<string | null>(null)

  const [pendingStop, setPendingStop] = useState<PendingStopRequest | null>(null)
  const [stopTunnelBusy, setStopTunnelBusy] = useState(false)
  const [stopTunnelError, setStopTunnelError] = useState<string | null>(null)

  const connectionsTabRef = useRef<HTMLButtonElement | null>(null)
  const newTabRef = useRef<HTMLButtonElement | null>(null)
  const inFlightRefreshRef = useRef<Promise<Snapshot> | null>(null)
  const lastRefreshAtRef = useRef<number>(0)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  // Monotonic 15s clock tick for Guest countdowns
  useEffect(() => {
    if (!snapshot?.guest || snapshot.guest.status !== 'active') return
    const timer = window.setInterval(() => {
      setNowMs(performance.now())
    }, 15000)
    return () => window.clearInterval(timer)
  }, [snapshot?.guest])

  const elapsedSec = Math.max(0, Math.floor((nowMs - snapshotAtMs) / 1000))

  // Surface 30m and 5m Guest renewal reminders once per expiration epoch
  useEffect(() => {
    if (!snapshot) return
    const guestState = resolveGuestState(snapshot, elapsedSec, snapshot.relay)
    if (guestState.kind !== 'active' || !guestState.reminderLevel || !guestState.expiresAt) {
      setGuestReminder(null)
      return
    }
    const key = `${guestState.expiresAt}:${guestState.reminderLevel}`
    if (!shownReminderKeysRef.current.has(key)) {
      shownReminderKeysRef.current.add(key)
      setGuestReminder({ key, level: guestState.reminderLevel })
    }
  }, [snapshot, elapsedSec])

  const showNotice = useCallback((text: string) => {
    setBanner({ kind: 'success', text })
  }, [])

  const showErrorBanner = useCallback((text: string) => {
    setBanner({ kind: 'error', text })
  }, [])

  useEffect(() => {
    if (!banner || banner.kind !== 'success') return
    const timer = window.setTimeout(() => {
      setBanner((current) => (current === banner ? null : current))
    }, 5000)
    return () => window.clearTimeout(timer)
  }, [banner])

  const refreshSnapshot = useCallback(
    async (options?: { silent?: boolean }): Promise<Snapshot> => {
      if (inFlightRefreshRef.current) {
        return inFlightRefreshRef.current
      }
      if (!options?.silent) {
        setRefreshing(true)
      }

      const promise = api
        .snapshot()
        .then((next) => {
          const ts = performance.now()
          setSnapshot(next)
          setSnapshotAtMs(ts)
          setNowMs(ts)
          setSnapshotError(null)
          lastRefreshAtRef.current = ts
          // Prune verifications for tunnels that are no longer running
          const runningSendIds = new Set(
            next.tunnels
              .filter((t) => t.direction === 'send' && t.status === 'running')
              .map((t) => t.id),
          )
          setVerifications((prev) => {
            let changed = false
            const cleaned: Record<string, VerificationRecord> = {}
            for (const [id, record] of Object.entries(prev)) {
              const lostLink =
                record.status === 'verified' && record.target.access !== null &&
                !next.links.some((link) =>
                  link.id === record.target.environmentId &&
                  link.reachable && !link.expired && link.access === record.target.access &&
                  link.tunnelName === next.tunnels.find((t) => t.id === id)?.name
                )
              if (runningSendIds.has(id) && !lostLink) {
                cleaned[id] = record
              } else {
                changed = true
              }
            }
            return changed ? cleaned : prev
          })
          return next
        })
        .catch((err) => {
          const msg = extractErrorMessage(err, strings.errors.genericActionFailed)
          setSnapshotError(msg)
          throw err
        })
        .finally(() => {
          inFlightRefreshRef.current = null
          setInitialLoading(false)
          if (!options?.silent) {
            setRefreshing(false)
          }
        })

      inFlightRefreshRef.current = promise
      return promise
    },
    [],
  )

  useEffect(() => {
    void refreshSnapshot().catch(() => undefined)
  }, [refreshSnapshot])

  useEffect(() => {
    const handleFocus = () => {
      if (performance.now() - lastRefreshAtRef.current > 1500) {
        void refreshSnapshot({ silent: true }).catch(() => undefined)
      }
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [refreshSnapshot])

  const hasStartingTunnel = Boolean(
    snapshot?.tunnels.some(
      (tunnel) => tunnel.status === 'starting' || tunnel.status === 'reconnecting',
    ),
  )
  useEffect(() => {
    const monitorGuest =
      snapshot?.relay?.host === snapshot?.officialRelay.host &&
      snapshot?.relay?.port === snapshot?.officialRelay.port &&
      snapshot?.credential === 'saved'
    const restoringGuest = monitorGuest && !snapshot?.guest && !snapshot?.guestError
    const monitorLinks = snapshot?.links.length && preferences.refresh !== 'manual'
    if (!snapshot?.tunnels.length && !monitorLinks && !monitorGuest) {
      return
    }
    const interval = window.setInterval(
      () => {
        void refreshSnapshot({ silent: true }).catch(() => undefined)
      },
      hasStartingTunnel || restoringGuest
        ? 2000
        : snapshot?.tunnels.length
          ? 10000
          : monitorLinks ? Number(preferences.refresh) * 1000 : 60000,
    )
    return () => window.clearInterval(interval)
  }, [
    hasStartingTunnel,
    refreshSnapshot,
    snapshot?.tunnels.length,
    snapshot?.links.length,
    snapshot?.relay?.host,
    snapshot?.relay?.port,
    snapshot?.credential,
    snapshot?.guest?.status,
    snapshot?.guestError,
    preferences.refresh,
  ])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (pendingUnlink || pendingStop || document.querySelector('dialog[open]')) {
        return
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'r') {
        event.preventDefault()
        void refreshSnapshot().catch(() => undefined)
      } else if (key === 'n') {
        event.preventDefault()
        setActiveTab('new')
      } else if (key === '1') {
        event.preventDefault()
        setActiveTab('connections')
      } else if (key === '2') {
        event.preventDefault()
        setActiveTab('new')
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [pendingUnlink, pendingStop, refreshSnapshot])

  const handleOpenT3 = useCallback(async () => {
    setOpeningT3(true)
    try {
      await api.openT3()
      window.setTimeout(() => {
        void refreshSnapshot({ silent: true }).catch(() => undefined)
      }, 900)
    } catch (err) {
      showErrorBanner(extractErrorMessage(err, strings.errors.openT3Failed))
    } finally {
      setOpeningT3(false)
    }
  }, [refreshSnapshot, showErrorBanner])

  const afterChange = useCallback(async () => {
    await inFlightRefreshRef.current?.catch(() => undefined)
    return refreshSnapshot({ silent: true })
  }, [refreshSnapshot])

  const handleGuestAccess = useCallback(
    async (action: GuestAction) => {
      const previous = snapshot?.guest
      try {
        await api.guestAccess(action)
      } catch (error) {
        await afterChange().catch(() => undefined)
        throw error
      }
      const { guest } = await afterChange()
      if (guest?.status !== 'active') return
      if (action === 'claim') {
        showNotice('Hong Kong Guest Access is active.')
      } else if (action === 'renew' && previous && guest.renewalsLeft < previous.renewalsLeft) {
        setGuestReminder(null)
        showNotice('Extended Hong Kong Guest Access by 6 hours.')
      }
    },
    [afterChange, showNotice, snapshot?.guest],
  )

  const handleVerifyTunnel = useCallback(
    async (tunnelId: string): Promise<VerifiedTunnel | null> => {
      setVerifications((prev) => ({
        ...prev,
        [tunnelId]: { status: 'checking' },
      }))
      try {
        const target = await api.verifyTunnel(tunnelId)
        setVerifications((prev) => ({
          ...prev,
          [tunnelId]: { status: 'verified', target, checkedAt: Date.now() },
        }))
        return target
      } catch (err) {
        const errorMsg = extractErrorMessage(err, strings.errors.verifyTunnelFailed)
        setVerifications((prev) => ({
          ...prev,
          [tunnelId]: { status: 'failed', error: errorMsg, checkedAt: Date.now() },
        }))
        return null
      }
    },
    [],
  )

  const handleSaveRelay = useCallback(
    async (relay: Relay) => {
      await api.saveRelay(relay)
      setVerifications({})
      await afterChange()
    },
    [afterChange],
  )

  const handleUpsertCustomRelay = useCallback(
    (entry: CustomRelay) => {
      setPreferences((current) => {
        const nextList = upsertCustomRelay(current.customRelays, entry, [
          snapshot?.officialRelay,
          snapshot?.legacyRelay,
        ])
        const next = { ...current, customRelays: nextList }
        setStorageError(!savePreferences(next))
        return next
      })
    },
    [snapshot?.officialRelay, snapshot?.legacyRelay],
  )

  const handleRemoveCustomRelay = useCallback((target: Relay) => {
    setPreferences((current) => {
      const nextList = removeCustomRelay(current.customRelays, target)
      const next = { ...current, customRelays: nextList }
      setStorageError(!savePreferences(next))
      return next
    })
  }, [])

  const handleStartTunnel = useCallback(
    async (input: TunnelInput): Promise<Snapshot> => {
      try {
        await api.startTunnel(input)
      } catch (err) {
        void refreshSnapshot({ silent: true }).catch(() => undefined)
        throw err
      }
      return afterChange()
    },
    [afterChange, refreshSnapshot],
  )

  const handleLink = useCallback(
    async (input: LinkInput) => {
      await api.link(input)
      await afterChange()
    },
    [afterChange],
  )

  const handleConfirmUnlink = async () => {
    if (!pendingUnlink) return
    setUnlinkBusy(true)
    setUnlinkError(null)
    try {
      const targetName = pendingUnlink.name
      const unlinkResult = await api.unlink(pendingUnlink.id)
      await afterChange()
      setPendingUnlink(null)
      if (unlinkResult) showNotice(strings.dialogs.unlinkedAndEndedNotice(targetName))
      else showErrorBanner(strings.dialogs.unlinkedNotice(targetName))
    } catch (err) {
      setUnlinkError(extractErrorMessage(err, strings.errors.unlinkFailed))
    } finally {
      setUnlinkBusy(false)
    }
  }

  const handleConfirmStopTunnels = async () => {
    if (!pendingStop) return
    setStopTunnelBusy(true)
    setStopTunnelError(null)
    try {
      for (const tunnel of pendingStop.tunnels) {
        await api.stopTunnel(tunnel.id)
      }
      await afterChange()
      const label = pendingStop.label
      setPendingStop(null)
      showNotice(strings.dialogs.stoppedTunnelNotice(label))
    } catch (err) {
      void refreshSnapshot({ silent: true }).catch(() => undefined)
      setStopTunnelError(extractErrorMessage(err, strings.errors.stopTunnelFailed))
    } finally {
      setStopTunnelBusy(false)
    }
  }

  const openNewConnectionWithPreset = useCallback((nextPreset?: NewConnectionPreset) => {
    if (nextPreset) {
      setPreset(nextPreset)
    }
    setActiveTab('new')
  }, [])

  const consumePreset = useCallback(() => {
    setPreset(null)
  }, [])

  const currentGuest = snapshot ? resolveGuestState(snapshot, elapsedSec, snapshot.relay) : null

  return (
    <div className="app-shell">
      {profileAction && snapshot ? (
        <ProfileEditor
          action={profileAction}
          snapshot={snapshot}
          elapsedSec={elapsedSec}
          customRelays={preferences.customRelays}
          close={() => setProfileAction(null)}
          onChanged={afterChange}
          onNotice={showNotice}
          onGuestAccess={handleGuestAccess}
          onStartTunnel={handleStartTunnel}
          onSaveRelay={handleSaveRelay}
        />
      ) : null}

      <header className="toolbar">
        <div className="toolbar-brand">
          <BrandMark size={25} />
          <div className="toolbar-titles">
            <span className="toolbar-app-name">{strings.app.name}</span>
            <AboutWorkCody
              preferences={preferences}
              change={change}
              onUpsertCustomRelay={handleUpsertCustomRelay}
              onRemoveCustomRelay={handleRemoveCustomRelay}
              storageError={storageError}
              snapshot={snapshot}
              elapsedSec={elapsedSec}
              onGuestAccess={handleGuestAccess}
              onSaveRelay={handleSaveRelay}
              onChanged={afterChange}
            />
            <span className="toolbar-divider" aria-hidden="true">
              ·
            </span>
            <span className="toolbar-subtitle">{strings.app.subtitle}</span>
          </div>
        </div>

        <div className="toolbar-controls">
          <div
            className="theme-switcher"
            role="group"
            aria-label={strings.toolbar.themeGroupLabel}
          >
            <button
              type="button"
              className={`theme-btn ${theme === 'system' ? 'theme-btn-active' : ''}`}
              aria-pressed={theme === 'system'}
              title={strings.toolbar.themeSystem}
              onClick={() => setTheme('system')}
            >
              <Monitor size={13} aria-hidden="true" />
              <span>{strings.toolbar.themeSystem}</span>
            </button>
            <button
              type="button"
              className={`theme-btn ${theme === 'light' ? 'theme-btn-active' : ''}`}
              aria-pressed={theme === 'light'}
              title={strings.toolbar.themeLight}
              onClick={() => setTheme('light')}
            >
              <Sun size={13} aria-hidden="true" />
              <span>{strings.toolbar.themeLight}</span>
            </button>
            <button
              type="button"
              className={`theme-btn ${theme === 'dark' ? 'theme-btn-active' : ''}`}
              aria-pressed={theme === 'dark'}
              title={strings.toolbar.themeDark}
              onClick={() => setTheme('dark')}
            >
              <Moon size={13} aria-hidden="true" />
              <span>{strings.toolbar.themeDark}</span>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            title={strings.toolbar.refreshShortcutTitle(snapshot?.platform === 'linux')}
            onClick={() => void refreshSnapshot().catch(() => undefined)}
            disabled={refreshing || initialLoading}
          >
            <RefreshCw size={13} className={refreshing ? 'spin' : ''} aria-hidden="true" />
            <span>{refreshing ? strings.toolbar.refreshing : strings.toolbar.refresh}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            title={strings.toolbar.openT3Title(snapshot?.platform === 'linux')}
            onClick={() => void handleOpenT3()}
            disabled={openingT3}
          >
            <span>{strings.toolbar.openT3}</span>
            <ExternalLink size={13} aria-hidden="true" />
          </button>
        </div>
      </header>

      {initialLoading && !snapshot ? (
        <main className="center-state" aria-live="polite">
          <RefreshCw size={18} className="spin muted-icon" aria-hidden="true" />
          <p className="center-state-text">{strings.app.loadingSnapshot}</p>
        </main>
      ) : !snapshot ? (
        <main className="center-state">
          <div role="alert" className="fatal-card">
            <AlertCircle size={20} className="err-icon" aria-hidden="true" />
            <h1 className="fatal-title">{strings.app.snapshotFailedTitle}</h1>
            {snapshotError ? <p className="fatal-body selectable">{snapshotError}</p> : null}
            <div className="fatal-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void refreshSnapshot().catch(() => undefined)}
                disabled={refreshing}
              >
                <RefreshCw size={13} className={refreshing ? 'spin' : ''} aria-hidden="true" />
                <span>{strings.app.retry}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleOpenT3()}
                disabled={openingT3}
              >
                <span>{strings.toolbar.openT3}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </main>
      ) : (
        <div className="app-body">
          <ReadinessSidebar
            snapshot={snapshot}
            elapsedSec={elapsedSec}
            customRelays={preferences.customRelays}
            onGuestAccess={handleGuestAccess}
          />

          <main className="workspace">
            <div className="workspace-topbar">
              <div
                role="tablist"
                aria-label={strings.tabs.workspaceLabel}
                className="workspace-tabs"
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault()
                    setActiveTab('new')
                    newTabRef.current?.focus()
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault()
                    setActiveTab('connections')
                    connectionsTabRef.current?.focus()
                  }
                }}
              >
                <button
                  ref={connectionsTabRef}
                  type="button"
                  role="tab"
                  id="tab-connections"
                  aria-selected={activeTab === 'connections'}
                  aria-controls="tabpanel-connections"
                  tabIndex={activeTab === 'connections' ? 0 : -1}
                  className={`workspace-tab ${
                    activeTab === 'connections' ? 'workspace-tab-active' : ''
                  }`}
                  onClick={() => setActiveTab('connections')}
                >
                  <span>{strings.tabs.connections}</span>
                  <span className="tab-badge">
                    {snapshot.links.length + snapshot.tunnels.length}
                  </span>
                </button>

                <button
                  ref={newTabRef}
                  type="button"
                  role="tab"
                  id="tab-new"
                  aria-selected={activeTab === 'new'}
                  aria-controls="tabpanel-new"
                  tabIndex={activeTab === 'new' ? 0 : -1}
                  className={`workspace-tab ${activeTab === 'new' ? 'workspace-tab-active' : ''}`}
                  onClick={() => setActiveTab('new')}
                >
                  <span>{strings.tabs.newConnection}</span>
                </button>
              </div>
            </div>

            <div className="workspace-scroll">
              <div className="workspace-inner">
                {snapshotError ? (
                  <div role="alert" className="banner banner-error">
                    <AlertCircle size={15} aria-hidden="true" />
                    <span className="banner-text selectable">{snapshotError}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void refreshSnapshot().catch(() => undefined)}
                      disabled={refreshing}
                    >
                      {strings.app.retry}
                    </button>
                  </div>
                ) : null}

                {guestReminder && currentGuest?.kind === 'active' ? (
                  <div role="status" className="inline-alert inline-alert-warn">
                    <div className="inline-alert-content">
                      <strong className="inline-alert-title">
                        Hong Kong Guest Access · {currentGuest.badgeLabel}
                      </strong>
                      <span className="inline-alert-body">
                        {currentGuest.canRenew
                          ? `Less than ${guestReminder.level === '5m' ? '5' : '30'} minutes remaining. Renew now to add 6 hours without disconnecting active tunnels.`
                          : `Less than ${guestReminder.level === '5m' ? '5' : '30'} minutes remaining. All 3 renewals have been used—prepare a self-hosted server in My Servers if needed.`}
                      </span>
                    </div>
                    <div className="inline-alert-actions">
                      {currentGuest.canRenew ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={remindingRenewBusy}
                          onClick={async () => {
                            setRemindingRenewBusy(true)
                            try {
                              await handleGuestAccess('renew')
                            } catch (err) {
                              showErrorBanner(
                                extractErrorMessage(err, strings.errors.guestAccessFailed),
                              )
                            } finally {
                              setRemindingRenewBusy(false)
                            }
                          }}
                        >
                          <Clock size={12} aria-hidden="true" />
                          <span>{strings.relay.renewAccess}</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="banner-dismiss"
                        aria-label={strings.dialogs.cancel}
                        onClick={() => setGuestReminder(null)}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : null}

                {banner ? (
                  <div
                    role={banner.kind === 'error' ? 'alert' : 'status'}
                    className={`banner ${
                      banner.kind === 'error' ? 'banner-error' : 'banner-success'
                    }`}
                  >
                    {banner.kind === 'error' ? (
                      <AlertCircle size={15} aria-hidden="true" />
                    ) : (
                      <CheckCircle2 size={15} aria-hidden="true" />
                    )}
                    <span className="banner-text selectable">{banner.text}</span>
                    <button
                      type="button"
                      className="banner-dismiss"
                      aria-label={strings.dialogs.cancel}
                      onClick={() => setBanner(null)}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                {activeTab === 'connections' ? (
                  <div
                    role="tabpanel"
                    id="tabpanel-connections"
                    aria-labelledby="tab-connections"
                  >
                    <ConnectionsPane
                      onProfile={setProfileAction}
                      snapshot={snapshot}
                      elapsedSec={elapsedSec}
                      customRelays={preferences.customRelays}
                      verifications={verifications}
                      refreshing={refreshing}
                      openingT3={openingT3}
                      onRefresh={() => void refreshSnapshot().catch(() => undefined)}
                      onOpenT3={() => void handleOpenT3()}
                      onOpenNewConnection={() => openNewConnectionWithPreset()}
                      onVerifyTunnel={handleVerifyTunnel}
                      onLink={handleLink}
                      onRequestUnlink={(env) => {
                        setUnlinkError(null)
                        setPendingUnlink(env)
                      }}
                      onRequestStopTunnels={(tunnels, label) => {
                        setStopTunnelError(null)
                        setPendingStop({ tunnels, label })
                      }}
                    />
                  </div>
                ) : (
                  <div role="tabpanel" id="tabpanel-new" aria-labelledby="tab-new">
                    <NewConnectionPane
                      defaults={preferences}
                      onProfile={setProfileAction}
                      snapshot={snapshot}
                      elapsedSec={elapsedSec}
                      customRelays={preferences.customRelays}
                      verifications={verifications}
                      preset={preset}
                      refreshing={refreshing}
                      openingT3={openingT3}
                      onConsumePreset={consumePreset}
                      onUpsertCustomRelay={handleUpsertCustomRelay}
                      onRemoveCustomRelay={handleRemoveCustomRelay}
                      onGuestAccess={handleGuestAccess}
                      onSaveRelay={handleSaveRelay}
                      onStartTunnel={handleStartTunnel}
                      onVerifyTunnel={handleVerifyTunnel}
                      onLink={handleLink}
                      onRequestUnlink={(env) => {
                        setUnlinkError(null)
                        setPendingUnlink(env)
                      }}
                      onOpenT3={() => void handleOpenT3()}
                      onRefresh={() => void refreshSnapshot().catch(() => undefined)}
                      onNotice={showNotice}
                    />
                  </div>
                )}
              </div>
            </div>
          </main>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingUnlink)}
        title={pendingUnlink ? strings.dialogs.unlinkTitle(pendingUnlink.name) : ''}
        description={pendingUnlink ? strings.dialogs.unlinkDescription(pendingUnlink.name) : ''}
        footnote={strings.dialogs.unlinkFootnote}
        confirmLabel={strings.dialogs.unlinkConfirm}
        confirmBusyLabel={strings.dialogs.unlinkingConfirm}
        busy={unlinkBusy}
        errorMessage={unlinkError}
        onConfirm={() => void handleConfirmUnlink()}
        onCancel={() => {
          if (!unlinkBusy) {
            setPendingUnlink(null)
            setUnlinkError(null)
          }
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingStop)}
        title={pendingStop ? strings.dialogs.stopTunnelTitle(pendingStop.label) : ''}
        description={
          pendingStop
            ? pendingStop.tunnels.length > 1
              ? 'Stops both Send and Receive STCP tunnels for this collaborating device.'
              : pendingStop.tunnels[0]?.direction === 'send'
                ? strings.dialogs.stopTunnelDescriptionSend(pendingStop.tunnels[0].localPort)
                : strings.dialogs.stopTunnelDescriptionReceive
            : ''
        }
        footnote={strings.dialogs.stopTunnelFootnote}
        confirmLabel={strings.dialogs.stopTunnelConfirm}
        confirmBusyLabel={strings.dialogs.stoppingTunnelConfirm}
        busy={stopTunnelBusy}
        errorMessage={stopTunnelError}
        onConfirm={() => void handleConfirmStopTunnels()}
        onCancel={() => {
          if (!stopTunnelBusy) {
            setPendingStop(null)
            setStopTunnelError(null)
          }
        }}
      />
    </div>
  )
}
