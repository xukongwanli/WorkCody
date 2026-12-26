import { useEffect, useId, useState, type FormEvent } from 'react'
import { ChevronRight, Copy, Server } from 'lucide-react'
import { api, type Relay, type Snapshot } from '../bridge'
import { sameRelay as matches } from './connectionWizard'
import { strings } from '../strings'
import { copyPlainText, extractErrorMessage, validateRelayInput } from '../utils'

export interface RelaySectionProps {
  variant: 'flow' | 'settings'
  snapshot: Snapshot
  onChanged?: () => Promise<Snapshot>
  onSaveRelay: (relay: Relay) => Promise<void>
  onSaved?: (message: string) => void
}

function LinuxRelayHelp({ present }: { present: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  const command = present ? strings.relay.checkCommand : strings.relay.setupCommand
  return (
    <div className="relay-help">
      <strong>{present ? strings.relay.tokenSaved : strings.relay.tokenMissing}</strong>
      <p className="field-hint">{present ? strings.relay.checkHint : strings.relay.setupHint}</p>
      <div className="relay-command">
        <code className="mono selectable">{command}</code>
        <button
          type="button"
          className="btn-inline-copy"
          onClick={async () => setCopied(await copyPlainText(command))}
        >
          <Copy size={12} aria-hidden="true" />
          <span>{copied ? strings.relay.copied : strings.relay.copy}</span>
        </button>
      </div>
      {copied === false && <span role="status">{strings.relay.copyFailed}</span>}
      <p className="field-hint">{strings.relay.tokenBoundary}</p>
    </div>
  )
}

const openRelay = () => window.dispatchEvent(new Event('workcody-relay'))

export function RelaySummary({ snapshot }: { snapshot: Snapshot }) {
  const { relay, officialRelay, legacyRelay, credential, authentication, settingsError } = snapshot
  const official = matches(relay, officialRelay)
  const legacy = matches(relay, legacyRelay)
  const warning = settingsError
    ? 'Check relay settings'
    : legacy
      ? 'Legacy relay · Review migration'
      : official && credential === 'missing'
        ? 'Owner setup required'
        : authentication?.error
          ? 'Check connection'
          : null
  return (
    <button
      className="readiness-row relay-details-button"
      type="button"
      onClick={openRelay}
      aria-haspopup="dialog"
      aria-label="Relay details"
    >
      <span className="readiness-row-main">
        <span
          className={`status-dot status-dot-${warning ? 'warn' : authentication ? 'ok' : 'neutral'}`}
        />
        <span className="readiness-row-text">
          <span className="readiness-label">{strings.relay.label}</span>
          <span className="readiness-value">
            {official || legacy
              ? strings.relay.officialName
              : (relay?.host ?? strings.relay.notConfigured)}
          </span>
          {warning && <span className="warn-text">{warning}</span>}
        </span>
      </span>
      <ChevronRight size={14} aria-hidden="true" />
    </button>
  )
}

function RelayChecks({ snapshot, onChanged }: Pick<RelaySectionProps, 'snapshot' | 'onChanged'>) {
  const {
    relay,
    credential,
    authentication: result,
    tunnels,
    profiles,
    legacyRelay,
    officialRelay,
  } = snapshot
  const [busy, setBusy] = useState<'test' | 'move' | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const count = profiles.filter((p) => matches(p.relay, legacyRelay)).length
  const legacy = matches(relay, legacyRelay)
  const official = matches(relay, officialRelay)
  const credentialLabel = { unchecked: 'Not checked', missing: 'Missing', saved: 'Saved' }[
    credential
  ]

  async function run(action: 'test' | 'move') {
    if (!relay || busy) return
    setBusy(action)
    setError('')
    setNotice('')
    try {
      if (action === 'test') await api.testRelay(relay)
      else await api.moveHkProfiles()
      await onChanged?.()
      if (action === 'move')
        setNotice('Saved connections moved. Reconnect with the original tunnel secrets.')
    } catch (err) {
      setError(extractErrorMessage(err, strings.errors.genericActionFailed))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="relay-checks">
      <dl>
        <dt>Credential</dt>
        <dd>{credential === 'missing' && !official && !legacy ? 'None saved' : credentialLabel}</dd>
        <dt>Authentication</dt>
        <dd aria-live="polite">
          {busy === 'test' ? (
            'Checking…'
          ) : !result ? (
            'Not checked'
          ) : (
            <>
              <span className={result.error ? 'warn-text' : 'pill pill-ok'}>
                {result.error ? 'Failed' : 'Verified'}
              </span>
              <time dateTime={new Date(result.checkedAt).toISOString()}>
                {new Date(result.checkedAt).toLocaleString('en')} · {result.elapsedMs} ms
              </time>
            </>
          )}
        </dd>
        <dt>Active Tunnels</dt>
        <dd>{tunnels.filter((t) => t.status === 'running').length}</dd>
      </dl>
      {result?.error && !busy && (
        <p role="alert" className="field-error">
          {result.error}
        </p>
      )}
      <div className="relay-test-action">
        <button
          className="btn btn-secondary btn-sm"
          type="button"
          disabled={!!busy || !relay || !!snapshot.settingsError}
          onClick={() => void run('test')}
        >
          Test Connection
        </button>
        <span className="field-hint">
          Checks TLS and login, then disconnects. No tunnel or T3 link is created.
        </span>
      </div>
      {legacy && (
        <p className="field-hint">
          This is the old Hong Kong server. Coordinate with both ends, stop tunnels, then choose
          Change → Use Hong Kong. Set up new access and test it before moving saved connections.
          Your visitor ports stay the same.
        </p>
      )}
      {official && count > 0 && (
        <>
          <p className="field-hint">
            {count} saved {count === 1 ? 'connection uses' : 'connections use'} the old Hong Kong
            server. Move them together after testing access and stopping all tunnels. Both ends need
            the same server. To move one at a time, edit a saved connection and choose Use selected
            relay.
          </p>
          <button
            className="btn btn-secondary btn-sm"
            type="button"
            disabled={!!busy || !result || !!result.error || tunnels.length > 0}
            onClick={() => void run('move')}
          >
            Move Saved Connections ({count})
          </button>
        </>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="field-hint" role="status">
          {notice}
        </p>
      )}
    </div>
  )
}

export function RelaySection({
  variant,
  snapshot,
  onSaveRelay,
  onSaved,
  onChanged,
}: RelaySectionProps) {
  const { relay, officialRelay: official, platform, hkTokenPresent } = snapshot
  const hostId = useId()
  const portId = useId()

  const [editing, setEditing] = useState(false)
  const [host, setHost] = useState(relay?.host ?? '')
  const [port, setPort] = useState(String(relay?.port ?? official.port))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!editing) {
      setHost(relay?.host ?? '')
      setPort(String(relay?.port ?? official.port))
      setError(null)
    }
  }, [relay, editing, official.port])

  // In the STCP connection flow, show the form automatically ONLY when no relay is configured yet.
  const showForm = relay === null || editing

  const handleOpenEdit = () => {
    setHost(relay?.host ?? '')
    setPort(String(relay?.port ?? official.port))
    setError(null)
    setEditing(true)
  }

  const handleCancel = () => {
    setHost(relay?.host ?? '')
    setPort(String(relay?.port ?? official.port))
    setError(null)
    setEditing(false)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)

    const result = validateRelayInput(host, port)
    if (!result.ok) {
      if (result.reason === 'emptyHost') {
        setError(strings.validation.relayHostRequired)
      } else if (result.reason === 'hostHasSchemeOrPort') {
        setError(strings.validation.relayHostHasSchemeOrPort)
      } else {
        setError(strings.validation.relayPortInvalid)
      }
      return
    }

    setSaving(true)
    try {
      await onSaveRelay(result.relay)
      setEditing(false)
      onSaved?.(strings.relay.savedNotice(result.relay.host, result.relay.port))
    } catch (err) {
      setError(extractErrorMessage(err, strings.errors.saveRelayFailed))
    } finally {
      setSaving(false)
    }
  }

  const isOfficial = matches(relay, official)
  const shortcut = (
    <button
      className="btn-link"
      type="button"
      disabled={saving}
      onClick={() => {
        setHost(official.host)
        setPort(String(official.port))
        setError(null)
      }}
    >
      {strings.relay.restore}
    </button>
  )

  if (!showForm && relay) {
    return (
      <>
        <div className="relay-summary-bar">
          <div className="relay-summary-text">
            <Server size={14} aria-hidden="true" className="muted-icon" />
            <span className="muted">{strings.relay.summaryPrefix}</span>
            {isOfficial && <strong>{strings.relay.officialName}</strong>}
            <span className="mono selectable">
              {strings.relay.configuredValue(relay.host, relay.port)}
            </span>
          </div>
          <button type="button" className="btn-link" onClick={handleOpenEdit}>
            {strings.relay.editButton}
          </button>
        </div>
        {snapshot.settingsError && (
          <p className="field-error" role="alert">
            {snapshot.settingsError}
          </p>
        )}
        {variant === 'settings' ? (
          <RelayChecks
            key={relay.host + ':' + relay.port}
            snapshot={snapshot}
            onChanged={onChanged}
          />
        ) : (
          <button className="btn-link relay-test-link" type="button" onClick={openRelay}>
            Relay details &amp; connection test
          </button>
        )}
        {isOfficial &&
          (platform === 'linux' ? (
            <LinuxRelayHelp key={String(hkTokenPresent)} present={hkTokenPresent === true} />
          ) : (
            <p className="field-hint">{strings.relay.officialHint}</p>
          ))}
      </>
    )
  }

  return (
    <form
      className="relay-flow-card"
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && relay && !saving) {
          e.stopPropagation()
          handleCancel()
        }
      }}
    >
      <div className="relay-flow-header">
        <Server size={15} aria-hidden="true" className="muted-icon" />
        <div>
          <h4 className="relay-flow-title">{strings.relay.neededHeading}</h4>
          <p className="relay-flow-desc">{strings.relay.neededDescription}</p>
        </div>
      </div>

      {shortcut}
      {matches(relay, snapshot.legacyRelay) && (
        <p className="field-hint">
          Switching keeps your visitor ports. Saved connections stay on the old server until you
          move them. New access is required.
        </p>
      )}
      <div className="relay-grid">
        <div className="field">
          <label htmlFor={hostId} className="field-label">
            {strings.relay.hostLabel}
          </label>
          <input
            id={hostId}
            type="text"
            className="input mono"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder={strings.relay.hostPlaceholder}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={saving}
          />
        </div>
        <div className="field field-port">
          <label htmlFor={portId} className="field-label">
            {strings.relay.portLabel}
          </label>
          <input
            id={portId}
            type="text"
            inputMode="numeric"
            className="input mono"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            placeholder={strings.relay.portPlaceholder}
            autoComplete="off"
            spellCheck={false}
            disabled={saving}
          />
        </div>
      </div>

      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}

      <div className="relay-form-actions">
        {relay ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleCancel}
            disabled={saving}
          >
            {strings.relay.cancelButton}
          </button>
        ) : null}
        <button type="submit" className="btn btn-secondary btn-sm" disabled={saving}>
          {saving ? strings.relay.savingButton : strings.relay.saveButton}
        </button>
      </div>
    </form>
  )
}
