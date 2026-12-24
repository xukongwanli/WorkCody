import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Moon,
  Monitor,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react'
import {
  api,
  type LinkedEnvironment,
  type LinkInput,
  type Relay,
  type Snapshot,
  type Tunnel,
  type TunnelInput,
} from './bridge'
import { ProfileEditor, type ProfileAction } from './components/Profiles'
import { BrandMark } from './components/BrandMark'
import { AboutWorkCody } from './components/AboutWorkCody'
import { ConfirmDialog } from './components/ConfirmDialog'
import { ConnectionsPane } from './components/ConnectionsPane'
import {
  NewConnectionPane,
  type NewConnectionPreset,
} from './components/NewConnectionPane'
import { ReadinessSidebar } from './components/ReadinessSidebar'
import { strings } from './strings'
import { extractErrorMessage } from './utils'
import { loadPreferences, saveLocal, type Preferences } from './preferences'

type ActiveTab = 'connections' | 'new'

interface BannerMessage {
  kind: 'success' | 'error'
  text: string
}

export function App() {
  const [preferences, setPreferences] = useState(loadPreferences)
  const [storageError, setStorageError] = useState(false)
  const { theme } = preferences
  function change(patch: Partial<Preferences>) {
    const next = { ...preferences, ...patch }
    setStorageError(!saveLocal('settings', next))
    setPreferences(next)
  }
  const setTheme = (theme: Preferences['theme']) => change({theme})
  const [activeTab, setActiveTab] = useState<ActiveTab>(preferences.start)
  const [profileAction, setProfileAction] = useState<ProfileAction | null>(null)
  const [preset, setPreset] = useState<NewConnectionPreset | null>(null)

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [initialLoading, setInitialLoading] = useState(true)
  const [snapshotError, setSnapshotError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [openingT3, setOpeningT3] = useState(false)
  const [banner, setBanner] = useState<BannerMessage | null>(null)

  // Destructive confirmation modals
  const [pendingUnlink, setPendingUnlink] = useState<LinkedEnvironment | null>(null)
  const [unlinkBusy, setUnlinkBusy] = useState(false)
  const [unlinkError, setUnlinkError] = useState<string | null>(null)

  const [pendingStopTunnel, setPendingStopTunnel] = useState<Tunnel | null>(null)
  const [stopTunnelBusy, setStopTunnelBusy] = useState(false)
  const [stopTunnelError, setStopTunnelError] = useState<string | null>(null)

  const connectionsTabRef = useRef<HTMLButtonElement | null>(null)
  const newTabRef = useRef<HTMLButtonElement | null>(null)
  const inFlightRefreshRef = useRef<Promise<Snapshot> | null>(null)
  const lastRefreshAtRef = useRef<number>(0)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const showNotice = useCallback((text: string) => {
    setBanner({ kind: 'success', text })
  }, [])

  const showErrorBanner = useCallback((text: string) => {
    setBanner({ kind: 'error', text })
  }, [])

  useEffect(() => {
    if (!banner || banner.kind !== 'success') {
      return
    }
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
          setSnapshot(next)
          setSnapshotError(null)
          lastRefreshAtRef.current = Date.now()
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

  // Initial load
  useEffect(() => {
    void refreshSnapshot().catch(() => undefined)
  }, [refreshSnapshot])

  // Refresh quietly when returning from T3 Code window
  useEffect(() => {
    const handleFocus = () => {
      if (Date.now() - lastRefreshAtRef.current > 1500) {
        void refreshSnapshot({ silent: true }).catch(() => undefined)
      }
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [refreshSnapshot])

  // Recheck running tunnels too, so losing the relay never leaves a stale green indicator.
  const hasStartingTunnel = Boolean(
    snapshot?.tunnels.some((tunnel) => tunnel.status === 'starting'),
  )
  useEffect(() => {
    const monitorLinks = snapshot?.links.length && preferences.refresh !== 'manual'
    if (!snapshot?.tunnels.length && !monitorLinks) {
      return
    }
    const interval = window.setInterval(() => {
      void refreshSnapshot({ silent: true }).catch(() => undefined)
    }, hasStartingTunnel ? 2000 : snapshot?.tunnels.length ? 10000 : Number(preferences.refresh) * 1000)
    return () => window.clearInterval(interval)
  }, [hasStartingTunnel, refreshSnapshot, snapshot?.tunnels.length, snapshot?.links.length, preferences.refresh])

  // Desktop keyboard shortcuts (⌘R refresh, ⌘N new connection, ⌘1 / ⌘2 switch tabs)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (pendingUnlink || pendingStopTunnel || document.querySelector('dialog[open]')) {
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
  }, [pendingUnlink, pendingStopTunnel, refreshSnapshot])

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

  // An in-flight read may predate a mutation. Always fetch again after it finishes.
  const afterChange = useCallback(async () => {
    await inFlightRefreshRef.current?.catch(() => undefined)
    return refreshSnapshot({ silent: true })
  }, [refreshSnapshot])

  const handleSaveRelay = useCallback(
    async (relay: Relay) => {
      await api.saveRelay(relay)
      await afterChange()
    },
    [afterChange, refreshSnapshot],
  )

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
    [afterChange, refreshSnapshot],
  )

  const handleConfirmUnlink = async () => {
    if (!pendingUnlink) {
      return
    }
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

  const handleConfirmStopTunnel = async () => {
    if (!pendingStopTunnel) {
      return
    }
    setStopTunnelBusy(true)
    setStopTunnelError(null)
    try {
      const targetName = pendingStopTunnel.name
      await api.stopTunnel(pendingStopTunnel.id)
      await afterChange()
      setPendingStopTunnel(null)
      showNotice(strings.dialogs.stoppedTunnelNotice(targetName))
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

  return (
    <div className="app-shell">
      {profileAction && snapshot && <ProfileEditor action={profileAction} snapshot={snapshot}
        close={() => setProfileAction(null)} onChanged={afterChange} onNotice={showNotice}
        onStartTunnel={handleStartTunnel} onSaveRelay={handleSaveRelay} />}
      <header className="toolbar">
        <div className="toolbar-brand">
          <BrandMark size={25} />
          <div className="toolbar-titles">
            <span className="toolbar-app-name">{strings.app.name}</span>
            <AboutWorkCody preferences={preferences} change={change} storageError={storageError}
              snapshot={snapshot} onSaveRelay={handleSaveRelay} />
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
            <RefreshCw
              size={13}
              className={refreshing ? 'spin' : ''}
              aria-hidden="true"
            />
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
            {snapshotError ? (
              <p className="fatal-body selectable">{snapshotError}</p>
            ) : null}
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
            onSaveRelay={handleSaveRelay}
            onNotice={showNotice}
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
                  className={`workspace-tab ${
                    activeTab === 'new' ? 'workspace-tab-active' : ''
                  }`}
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
                      refreshing={refreshing}
                      openingT3={openingT3}
                      onRefresh={() => void refreshSnapshot().catch(() => undefined)}
                      onOpenT3={() => void handleOpenT3()}
                      onOpenNewConnection={() => openNewConnectionWithPreset()}
                      onOpenNewStcpTunnel={() =>
                        openNewConnectionWithPreset({
                          direction: 'send',
                          transport: 'stcp',
                        })
                      }
                      onPairWithVisitorUrl={(visitorUrl) =>
                        openNewConnectionWithPreset({
                          direction: 'send',
                          transport: 'direct',
                          prefillUrl: visitorUrl,
                        })
                      }
                      onRequestUnlink={(env) => {
                        setUnlinkError(null)
                        setPendingUnlink(env)
                      }}
                      onRequestStopTunnel={(tunnel) => {
                        setStopTunnelError(null)
                        setPendingStopTunnel(tunnel)
                      }}
                    />
                  </div>
                ) : (
                  <div role="tabpanel" id="tabpanel-new" aria-labelledby="tab-new">
                    <NewConnectionPane
                      defaults={preferences}
                      onProfile={setProfileAction}
                      snapshot={snapshot}
                      preset={preset}
                      refreshing={refreshing}
                      openingT3={openingT3}
                      onConsumePreset={consumePreset}
                      onSaveRelay={handleSaveRelay}
                      onStartTunnel={handleStartTunnel}
                      onRequestStopTunnel={(tunnel) => {
                        setStopTunnelError(null)
                        setPendingStopTunnel(tunnel)
                      }}
                      onLink={handleLink}
                      onOpenT3={() => void handleOpenT3()}
                      onRefresh={() => void refreshSnapshot().catch(() => undefined)}
                      onNotice={showNotice}
                      onLinkedSuccess={(msg) => {
                        showNotice(msg)
                        setActiveTab('connections')
                      }}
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
        description={
          pendingUnlink ? strings.dialogs.unlinkDescription(pendingUnlink.name) : ''
        }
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
        open={Boolean(pendingStopTunnel)}
        title={
          pendingStopTunnel ? strings.dialogs.stopTunnelTitle(pendingStopTunnel.name) : ''
        }
        description={
          pendingStopTunnel
            ? pendingStopTunnel.direction === 'send'
              ? strings.dialogs.stopTunnelDescriptionSend(pendingStopTunnel.localPort)
              : strings.dialogs.stopTunnelDescriptionReceive
            : ''
        }
        footnote={strings.dialogs.stopTunnelFootnote}
        confirmLabel={strings.dialogs.stopTunnelConfirm}
        confirmBusyLabel={strings.dialogs.stoppingTunnelConfirm}
        busy={stopTunnelBusy}
        errorMessage={stopTunnelError}
        onConfirm={() => void handleConfirmStopTunnel()}
        onCancel={() => {
          if (!stopTunnelBusy) {
            setPendingStopTunnel(null)
            setStopTunnelError(null)
          }
        }}
      />
    </div>
  )
}
