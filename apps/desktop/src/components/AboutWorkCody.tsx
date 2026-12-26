import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  Network,
  RefreshCw,
  Server,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { version } from '../../package.json'
import { api, type GuestAction, type Relay, type Snapshot } from '../bridge.ts'
import type { CustomRelay, Preferences } from '../preferences.ts'
import { strings } from '../strings.ts'
import { useUpdates } from '../useUpdates.ts'
import { extractErrorMessage } from '../utils.ts'
import { BrandMark } from './BrandMark'
import { RelaySection } from './RelaySection'
import './settings.css'
import reactLicense from '../../node_modules/react/LICENSE?raw'
import lucideLicense from '../../node_modules/lucide-react/LICENSE?raw'
import tauriLicense from '../../node_modules/@tauri-apps/api/LICENSE-MIT?raw'
import apacheLicense from '../../node_modules/@tauri-apps/api/LICENSE-APACHE-2.0?raw'

const license = [reactLicense, lucideLicense, tauriLicense, apacheLicense].join('\n\n')

const copy = strings.about
const sections = [
  ['General', SlidersHorizontal],
  ['Connections', Network],
  ['Relay Server', Server],
  ['Updates', RefreshCw],
  ['About', Info],
] as const
type Section = (typeof sections)[number][0]

type SelectablePrefKey = Exclude<keyof Preferences, 'customRelays'>

interface Props {
  preferences: Preferences
  change: (patch: Partial<Preferences>) => void
  onUpsertCustomRelay: (entry: CustomRelay) => void
  onRemoveCustomRelay: (relay: Relay) => void
  snapshot: Snapshot | null
  elapsedSec: number
  onGuestAccess: (action: GuestAction) => Promise<void>
  onSaveRelay: (relay: Relay) => Promise<void>
  onChanged: () => Promise<Snapshot>
  storageError: boolean
}

export function AboutWorkCody({
  preferences,
  change,
  onUpsertCustomRelay,
  onRemoveCustomRelay,
  snapshot,
  elapsedSec,
  onGuestAccess,
  onSaveRelay,
  onChanged,
  storageError,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<Section>('About')
  const [openError, setOpenError] = useState('')
  const { history, check, download, notify, checking, downloading, saved, error, dismiss } =
    useUpdates(preferences.frequency)
  const result = history.cached
  const available = result?.status === 'available'
  const busy = checking || downloading

  function show(page: Section) {
    if (document.querySelector('.dialog-backdrop, dialog[open]:not(.settings)')) return
    setSection(page)
    dialog.current?.showModal()
  }

  useEffect(() => {
    function menuAction(event: Event) {
      if (event.type === 'workcody-settings') show('General')
      else if (event.type === 'workcody-relay') show('Relay Server')
      else if (event.type === 'workcody-about') show('About')
      else {
        show('Updates')
        if (dialog.current?.open) void check(true)
      }
    }
    const events = ['workcody-about', 'workcody-updates', 'workcody-settings', 'workcody-relay']
    for (const name of events) window.addEventListener(name, menuAction)
    return () => {
      for (const name of events) window.removeEventListener(name, menuAction)
    }
  }, [check])

  async function openReleases() {
    setOpenError('')
    try {
      await api.openReleases()
    } catch (err) {
      setOpenError(extractErrorMessage(err, copy.openFailed))
    }
  }

  function option<K extends SelectablePrefKey>(
    key: K,
    title: string,
    choices: Record<Preferences[K], string>,
  ) {
    return (
      <label className="setting-option">
        <span>{title}</span>
        <select
          className="input"
          name={key}
          value={preferences[key]}
          onChange={(e) => change({ [key]: e.currentTarget.value as Preferences[K] })}
        >
          {Object.entries<string>(choices).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    )
  }

  return (
    <>
      <button
        id="about-workcody"
        type="button"
        className={notify ? 'version-button has-update' : 'version-button'}
        title={notify ? copy.available : copy.title}
        aria-haspopup="dialog"
        aria-label={[copy.title, version, notify && copy.available].filter(Boolean).join(', ')}
        onClick={() => show(notify ? 'Updates' : 'About')}
      >
        {notify ? <ArrowUpCircle size={13} /> : <Info size={13} />}
        <span className="version-number">v{version}</span>
        {notify && <span className="update-label">{copy.available}</span>}
      </button>

      <dialog ref={dialog} className="settings" aria-labelledby="settings-title">
        <nav aria-label="Settings">
          <div className="settings-brand">
            <BrandMark size={24} /> WorkCody
          </div>
          {sections.map(([page, Icon]) => (
            <button
              key={page}
              type="button"
              aria-current={page === section ? 'page' : undefined}
              onClick={() => setSection(page)}
            >
              <Icon size={15} />
              {page}
              {page === 'Updates' && notify && <i className="update-dot" />}
            </button>
          ))}
        </nav>
        <div className="settings-main">
          <header>
            <h2 id="settings-title">{section === 'About' ? copy.title : section}</h2>
            <button
              type="button"
              className="btn btn-ghost close-about"
              aria-label={copy.close}
              onClick={() => dialog.current?.close()}
            >
              <X size={16} />
            </button>
          </header>
          {storageError && (
            <p role="alert" className="warn-text">
              Could not save preferences on this device.
            </p>
          )}

          {section === 'General' && (
            <>
              {option('theme', 'Appearance', {
                system: 'Follow system',
                light: 'Light',
                dark: 'Dark',
              })}
              {option('start', 'Open at startup', {
                connections: 'Connections',
                new: 'New Connection',
              })}
              <p className="field-hint">
                Changes are saved on this device. Opening WorkCody never starts a tunnel or claims
                guest time automatically.
              </p>
            </>
          )}

          {section === 'Connections' && (
            <>
              {option('direction', 'Default collaboration mode', {
                send: 'Send Tasks',
                receive: 'Receive Tasks',
                'two-way': 'Two-way Teamwork',
              })}
              {option('refresh', 'Refresh linked devices', {
                '15': 'Every 15 seconds',
                '30': 'Every 30 seconds',
                '60': 'Every minute',
                manual: 'Manually',
              })}
              <p className="field-hint">
                All WorkCody connections use private STCP tunnels. Defaults apply to the next
                Create Connection form.
              </p>
            </>
          )}

          {section === 'Relay Server' &&
            (snapshot ? (
              <>
                <p className="dialog-description">
                  Choose an official or self-hosted server for private STCP tunnels. Stop active
                  tunnels before switching servers.
                </p>
                <RelaySection
                  variant="settings"
                  snapshot={snapshot}
                  elapsedSec={elapsedSec}
                  customRelays={preferences.customRelays}
                  onUpsertCustomRelay={onUpsertCustomRelay}
                  onRemoveCustomRelay={onRemoveCustomRelay}
                  onGuestAccess={onGuestAccess}
                  onChanged={onChanged}
                  onSaveRelay={onSaveRelay}
                />
              </>
            ) : (
              <p>Waiting for local settings…</p>
            ))}

          {(section === 'About' || section === 'Updates') && (
            <>
              <div className="settings-version">
                <BrandMark size={38} />
                <div>
                  <strong>WorkCody</strong>
                  <div className="installed-version selectable">
                    {copy.installed} · v{version}
                  </div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={openReleases}>
                  {copy.releases} <ExternalLink size={12} />
                </button>
              </div>
              {section === 'About' && (
                <>
                  <p className="dialog-description">
                    Connect T3 Code environments across teammates over private STCP tunnels. Manage
                    projects, tasks and approvals in T3 Code.
                  </p>
                  <details className="license">
                    <summary>Open-source licenses</summary>
                    <p>
                      WorkCody uses React (MIT), Tauri (MIT or Apache 2.0), Lucide (ISC) and frp
                      (Apache 2.0).
                    </p>
                    <pre className="selectable">{license}</pre>
                  </details>
                </>
              )}
              {section === 'Updates' && (
                <>
                  {option('frequency', 'Check for updates', {
                    daily: 'Daily',
                    weekly: 'Weekly',
                    manual: 'Manually',
                  })}
                  <p className="field-hint">
                    Checks the public GitHub release while WorkCody is open. You choose when to
                    download and install.
                  </p>
                </>
              )}
              <div className="update-action">
                <button
                  type="button"
                  className="btn btn-primary"
                  id="check-updates"
                  disabled={busy}
                  onClick={() => {
                    setSection('Updates')
                    void check(true)
                  }}
                >
                  <RefreshCw size={13} className={checking ? 'spin' : ''} />
                  {checking ? copy.checking : copy.check}
                </button>
                {history.attempted && (
                  <span className="field-hint">
                    Last attempt
                    <br />
                    {new Date(history.attempted).toLocaleString()}
                  </span>
                )}
              </div>
              {(openError || error) && (
                <div className="warn-text selectable" role="alert">
                  {openError || error}
                </div>
              )}
              {result && !checking && (
                <div role="status" className="release-result" data-status={result.status}>
                  {result.status === 'current' && !error && (
                    <strong className="release-heading">
                      <CheckCircle2 size={15} />
                      {result.version === version ? copy.current : copy.latest(result.version)}
                    </strong>
                  )}
                  {available && (
                    <>
                      <strong className="release-heading">
                        <ArrowUpCircle size={16} /> {copy.available} · v{result.version}
                      </strong>
                      <h3>{copy.notes}</h3>
                      <div className="release-notes selectable" tabIndex={0}>
                        {result.notes || copy.noNotes}
                      </div>
                      {saved ? (
                        <p className="selectable">
                          SHA-256 verified. Open {saved} to install manually.
                        </p>
                      ) : result.installer ? (
                        <>
                          <p className="field-hint">
                            {result.installer} · SHA-256 checked before saving to Downloads
                          </p>
                          <button
                            className="btn btn-primary"
                            disabled={busy}
                            onClick={() => void download(result)}
                          >
                            <Download size={14} />
                            {downloading ? 'Downloading and verifying…' : 'Download Update'}
                          </button>
                        </>
                      ) : (
                        <p>No installer with a SHA-256 digest is available for this platform.</p>
                      )}
                      {!saved && !busy && (
                        <div className="dismiss-release">
                          <button className="btn-link" onClick={() => dismiss(false)}>
                            Remind Me Later
                          </button>
                          <button className="btn-link" onClick={() => dismiss(true)}>
                            Skip This Version
                          </button>
                        </div>
                      )}
                      {!notify && !saved && (
                        <p className="field-hint">
                          {history.skipped === result.version
                            ? 'Alerts skipped for this version.'
                            : 'We’ll remind you in 24 hours.'}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </dialog>
    </>
  )
}
