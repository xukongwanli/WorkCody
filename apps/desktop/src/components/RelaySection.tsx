import { useId, useState, type FormEvent } from 'react'
import {
  ChevronRight,
  Clock,
  Pencil,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { api, type GuestAction, type Relay, type Snapshot } from '../bridge.ts'
import type { CustomRelay } from '../preferences.ts'
import { strings } from '../strings.ts'
import { extractErrorMessage, sanitizeDisplayLabel, validateRelayInput } from '../utils.ts'
import {
  collectMyServers,
  formatRelayName,
  isLegacyRelay,
  isOfficialRelay,
  resolveGuestState,
  sameRelay,
} from './connectionWizard.ts'

export interface RelaySectionProps {
  variant: 'flow' | 'settings'
  snapshot: Snapshot
  elapsedSec: number
  customRelays: readonly CustomRelay[]
  onUpsertCustomRelay: (entry: CustomRelay) => void
  onRemoveCustomRelay: (relay: Relay) => void
  onGuestAccess: (action: GuestAction) => Promise<void>
  onChanged?: () => Promise<Snapshot>
  onSaveRelay: (relay: Relay) => Promise<void>
  onSaved?: (message: string) => void
}

const openRelaySettings = () => window.dispatchEvent(new Event('workcody-relay'))

export function RelaySummary({
  snapshot,
  elapsedSec,
  customRelays,
  onGuestAccess,
}: {
  snapshot: Snapshot
  elapsedSec: number
  customRelays: readonly CustomRelay[]
  onGuestAccess: (action: GuestAction) => Promise<void>
}) {
  const { relay, officialRelay, legacyRelay, authentication, settingsError } = snapshot
  const [renewing, setRenewing] = useState(false)
  const official = isOfficialRelay(relay, officialRelay)
  const legacy = isLegacyRelay(relay, legacyRelay)
  const guestState = resolveGuestState(snapshot, elapsedSec, relay)
  const serverName = formatRelayName(relay, officialRelay, legacyRelay, customRelays)

  let warning: string | null = null
  if (settingsError) {
    warning = 'Check relay settings'
  } else if (legacy) {
    warning = 'Legacy server · Switch to Hong Kong'
  } else if (official) {
    if (
      guestState.kind === 'expired-final' ||
      guestState.kind === 'expired-renewable' ||
      guestState.kind === 'revoked' ||
      guestState.kind === 'banned'
    ) {
      warning = guestState.badgeLabel
    } else if (guestState.guestError) {
      warning = 'Check guest status'
    } else if (authentication?.error) {
      warning = 'Check connection'
    }
  } else if (authentication?.error) {
    warning = 'Check connection'
  }

  const dotTone =
    warning || guestState.reminderLevel
      ? 'warn'
      : (official && guestState.kind === 'active') || (!official && authentication && !authentication.error)
        ? 'ok'
        : 'neutral'

  const handleQuickRenew = async () => {
    if (renewing || !guestState.canRenew) return
    setRenewing(true)
    try {
      await onGuestAccess('renew')
    } catch {
      openRelaySettings()
    } finally {
      setRenewing(false)
    }
  }

  return (
    <div className="sidebar-relay-summary">
      <button
        className="readiness-row relay-details-button"
        type="button"
        onClick={openRelaySettings}
        aria-haspopup="dialog"
        aria-label="Relay server details"
      >
        <span className="readiness-row-main">
          <span className={`status-dot status-dot-${dotTone}`} />
          <span className="readiness-row-text">
            <span className="readiness-label">{strings.relay.label}</span>
            <span className="readiness-value">
              {serverName}
              {official && guestState.kind === 'active' ? ` · ${guestState.badgeLabel}` : ''}
              {official && guestState.kind === 'unclaimed' ? ' · Guest trial' : ''}
            </span>
            {warning ? <span className="warn-text">{warning}</span> : null}
          </span>
        </span>
        <ChevronRight size={14} aria-hidden="true" />
      </button>

      {official && (guestState.kind === 'active' || guestState.kind === 'expired-renewable') && guestState.canRenew ? (
        <div className="sidebar-relay-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm sidebar-renew-btn"
            disabled={renewing}
            onClick={() => void handleQuickRenew()}
          >
            <Clock size={12} aria-hidden="true" />
            <span>{renewing ? strings.relay.renewingGuest : strings.relay.renewAccess}</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

function RelayChecks({
  snapshot,
  elapsedSec,
  onChanged,
}: Pick<RelaySectionProps, 'snapshot' | 'elapsedSec' | 'onChanged'>) {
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
  const count = profiles.filter((p) => sameRelay(p.relay, legacyRelay)).length
  const legacy = isLegacyRelay(relay, legacyRelay)
  const official = isOfficialRelay(relay, officialRelay)
  const guestState = resolveGuestState(snapshot, elapsedSec, relay)

  let authStatusLabel = { unchecked: 'Not checked', missing: 'Missing', saved: 'Saved' }[
    credential
  ]
  if (official && guestState.guest) {
    authStatusLabel = guestState.badgeLabel
  } else if (credential === 'missing' && !official && !legacy) {
    authStatusLabel = 'None saved'
  }

  async function run(action: 'test' | 'move') {
    if (!relay || busy) return
    setBusy(action)
    setError('')
    setNotice('')
    try {
      if (action === 'test') await api.testRelay(relay)
      else await api.moveHkProfiles()
      await onChanged?.()
      if (action === 'move') {
        setNotice('Saved connections moved to Hong Kong. Reconnect with your saved invitation or secret.')
      }
    } catch (err) {
      setError(extractErrorMessage(err, strings.errors.genericActionFailed))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="relay-checks">
      <dl>
        <dt>Authorization</dt>
        <dd>{authStatusLabel}</dd>
        <dt>Address</dt>
        <dd className="mono selectable">
          {relay ? `${relay.host}:${relay.port}` : strings.relay.notConfigured}
        </dd>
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
          Verifies relay TLS and login only, then disconnects. Peer T3 reachability is verified
          separately after a tunnel starts.
        </span>
      </div>

      {legacy && (
        <p className="field-hint">
          This is the legacy Hong Kong address. Coordinate with your teammate, stop active tunnels,
          and switch to Official Servers → Hong Kong. Your reserved local ports stay intact.
        </p>
      )}

      {official && count > 0 && (
        <>
          <p className="field-hint">
            {count} saved {count === 1 ? 'connection still uses' : 'connections still use'} the
            legacy Hong Kong server. Move them after testing relay access and stopping active
            tunnels.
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
  elapsedSec,
  customRelays,
  onUpsertCustomRelay,
  onRemoveCustomRelay,
  onGuestAccess,
  onSaveRelay,
  onSaved,
  onChanged,
}: RelaySectionProps) {
  const { relay, officialRelay, legacyRelay, tunnels } = snapshot
  const nameId = useId()
  const hostId = useId()
  const portId = useId()

  const [addingCustom, setAddingCustom] = useState(false)
  const [editingOriginal, setEditingOriginal] = useState<Relay | null>(null)
  const [customName, setCustomName] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('7000')
  const [savingRelay, setSavingRelay] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [guestBusy, setGuestBusy] = useState<GuestAction | null>(null)
  const [guestActionError, setGuestActionError] = useState<string | null>(null)

  const myServers = collectMyServers(snapshot, customRelays)
  const officialSelected = isOfficialRelay(relay, officialRelay)
  const guestState = resolveGuestState(snapshot, elapsedSec, officialRelay)
  const hasActiveTunnels = tunnels.length > 0

  const handleSelectServer = async (target: Relay, displayLabel: string) => {
    if (sameRelay(target, relay) || savingRelay) return
    setFormError(null)
    if (hasActiveTunnels) {
      setFormError('Stop active STCP tunnels before switching relay servers.')
      return
    }
    setSavingRelay(true)
    try {
      await onSaveRelay(target)
      onSaved?.(strings.relay.savedNotice(displayLabel))
    } catch (err) {
      setFormError(extractErrorMessage(err, strings.errors.saveRelayFailed))
    } finally {
      setSavingRelay(false)
    }
  }

  const handleRunGuestAction = async (action: GuestAction) => {
    if (guestBusy) return
    setGuestActionError(null)
    setGuestBusy(action)
    try {
      if (!officialSelected && !hasActiveTunnels) {
        await onSaveRelay(officialRelay)
      }
      await onGuestAccess(action)
    } catch (err) {
      setGuestActionError(extractErrorMessage(err, strings.errors.guestAccessFailed))
    } finally {
      setGuestBusy(null)
    }
  }

  const openAddCustom = () => {
    setEditingOriginal(null)
    setCustomName('')
    setHost('')
    setPort('7000')
    setFormError(null)
    setAddingCustom(true)
  }

  const openEditCustom = (entry: CustomRelay) => {
    setEditingOriginal({ host: entry.host, port: entry.port })
    setCustomName(entry.name)
    setHost(entry.host)
    setPort(String(entry.port))
    setFormError(null)
    setAddingCustom(true)
  }

  const closeCustomForm = () => {
    setAddingCustom(false)
    setEditingOriginal(null)
    setFormError(null)
  }

  const handleSubmitCustom = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)

    const result = validateRelayInput(host, port)
    if (!result.ok) {
      if (result.reason === 'emptyHost') {
        setFormError(strings.validation.relayHostRequired)
      } else if (result.reason === 'hostHasSchemeOrPort') {
        setFormError(strings.validation.relayHostHasSchemeOrPort)
      } else {
        setFormError(strings.validation.relayPortInvalid)
      }
      return
    }

    if (
      isOfficialRelay(result.relay, officialRelay) ||
      isLegacyRelay(result.relay, legacyRelay)
    ) {
      setFormError('Hong Kong is already listed under Official Servers above.')
      return
    }

    const cleanName = sanitizeDisplayLabel(customName, 60) || result.relay.host
    const entry: CustomRelay = {
      name: cleanName,
      host: result.relay.host,
      port: result.relay.port,
    }

    if (
      editingOriginal &&
      (editingOriginal.host !== entry.host || editingOriginal.port !== entry.port)
    ) {
      onRemoveCustomRelay(editingOriginal)
    }
    onUpsertCustomRelay(entry)

    const shouldSwitch = !hasActiveTunnels && !sameRelay(result.relay, relay)
    if (!shouldSwitch) {
      setAddingCustom(false)
      setEditingOriginal(null)
      if (hasActiveTunnels && !sameRelay(result.relay, relay)) {
        onSaved?.(`Saved "${cleanName}" to My Servers. Stop active tunnels before switching to it.`)
      }
      return
    }

    setSavingRelay(true)
    try {
      await onSaveRelay(result.relay)
      setAddingCustom(false)
      setEditingOriginal(null)
      onSaved?.(strings.relay.savedNotice(cleanName))
    } catch (err) {
      setFormError(extractErrorMessage(err, strings.errors.saveRelayFailed))
    } finally {
      setSavingRelay(false)
    }
  }

  return (
    <div className="relay-picker-stack">
      <div className="relay-group-block">
        <div className="relay-group-header">
          <span className="field-label">{strings.relay.officialGroup}</span>
          {variant === 'flow' ? (
            <button type="button" className="btn-link" onClick={openRelaySettings}>
              Server details &amp; test
            </button>
          ) : null}
        </div>

        <div className={`relay-server-card ${officialSelected ? 'relay-server-card-active' : ''}`}>
          <div className="relay-server-row">
            <div className="relay-summary-text">
              <Server size={14} aria-hidden="true" className="muted-icon" />
              <strong>{strings.relay.officialName}</strong>
              <span className={`pill ${guestState.pillClass}`}>{guestState.badgeLabel}</span>
              {officialSelected ? <span className="direction-tag">Selected</span> : null}
            </div>

            <div className="relay-server-actions">
              {!officialSelected ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={savingRelay || hasActiveTunnels}
                  title={
                    hasActiveTunnels
                      ? 'Stop active tunnels before switching servers.'
                      : 'Switch to Hong Kong'
                  }
                  onClick={() => void handleSelectServer(officialRelay, strings.relay.officialName)}
                >
                  Use Hong Kong
                </button>
              ) : null}

              {guestState.canClaim ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(guestBusy) || (hasActiveTunnels && !officialSelected)}
                  onClick={() => void handleRunGuestAction('claim')}
                >
                  {guestBusy === 'claim'
                    ? strings.relay.claimingGuest
                    : strings.relay.continueAsGuest}
                </button>
              ) : null}

              {guestState.canRenew ? (
                <button
                  type="button"
                  className={
                    guestState.kind === 'expired-renewable'
                      ? 'btn btn-primary btn-sm'
                      : 'btn btn-secondary btn-sm'
                  }
                  disabled={Boolean(guestBusy)}
                  onClick={() => void handleRunGuestAction('renew')}
                >
                  <Clock size={12} aria-hidden="true" />
                  <span>
                    {guestBusy === 'renew' ? strings.relay.renewingGuest : strings.relay.renewAccess}
                  </span>
                </button>
              ) : null}

              {guestState.canRefresh ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={Boolean(guestBusy)}
                  onClick={() => void handleRunGuestAction('refresh')}
                >
                  <RefreshCw
                    size={12}
                    className={guestBusy === 'refresh' ? 'spin' : ''}
                    aria-hidden="true"
                  />
                  <span>
                    {guestBusy === 'refresh'
                      ? strings.relay.refreshingGuest
                      : strings.relay.refreshGuest}
                  </span>
                </button>
              ) : null}
            </div>
          </div>

          {guestState.kind === 'expired-final' ||
          guestState.kind === 'revoked' ||
          guestState.kind === 'banned' ? (
            <div
              role="status"
              className="inline-alert inline-alert-warn relay-guest-callout"
            >
              <div className="inline-alert-content">
                <strong className="inline-alert-title">
                  <ShieldAlert size={13} aria-hidden="true" /> {guestState.headline}
                </strong>
                <span className="inline-alert-body">{guestState.detail}</span>
              </div>
              {!addingCustom ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={openAddCustom}
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>{strings.relay.addCustomButton}</span>
                </button>
              ) : null}
            </div>
          ) : (
            <p className="field-hint relay-guest-note">
              {guestState.detail}
              {guestState.expiresAt && guestState.kind === 'active' ? (
                <>
                  {' · '}Expires{' '}
                  <time dateTime={new Date(guestState.expiresAt * 1000).toISOString()}>
                    {new Date(guestState.expiresAt * 1000).toLocaleString('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                  {' · '}Renewals left: {guestState.renewalsLeft} of 3
                </>
              ) : null}
            </p>
          )}

          {(guestActionError || snapshot.guestError) && (
            <p role="alert" className="field-error">
              {guestActionError || snapshot.guestError}
            </p>
          )}
        </div>
      </div>

      <div className="relay-group-block">
        <div className="relay-group-header">
          <span className="field-label">{strings.relay.myServersGroup}</span>
          {!addingCustom ? (
            <button type="button" className="btn-link" onClick={openAddCustom}>
              <Plus size={12} aria-hidden="true" />
              <span>{strings.relay.addCustomButton}</span>
            </button>
          ) : null}
        </div>

        {myServers.length === 0 && !addingCustom ? (
          <div className="quiet-empty-row relay-custom-empty">
            <span>No self-hosted STCP servers added yet.</span>
            <button type="button" className="btn-link" onClick={openAddCustom}>
              {strings.relay.addCustomButton}
            </button>
          </div>
        ) : null}

        {myServers.length > 0 ? (
          <ul className="entity-list" role="list">
            {myServers.map((entry) => {
              const entryRelay: Relay = { host: entry.host, port: entry.port }
              const selected = sameRelay(entryRelay, relay)
              const persistedInPrefs = customRelays.some(
                (c) => c.host === entry.host && c.port === entry.port,
              )

              return (
                <li
                  key={`${entry.host}:${entry.port}`}
                  className={`entity-row entity-row-compact ${
                    selected ? 'relay-custom-row-active' : ''
                  }`}
                >
                  <div className="entity-main">
                    <div className="entity-title-line">
                      <strong className="entity-name">{entry.name}</strong>
                      {selected ? (
                        <span className="pill pill-ok">Selected</span>
                      ) : (
                        <span className="pill pill-neutral">Available</span>
                      )}
                      {variant === 'settings' ? (
                        <span className="meta-caption mono selectable">
                          {entry.host}:{entry.port}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="entity-actions">
                    {!selected ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={savingRelay || hasActiveTunnels}
                        title={
                          hasActiveTunnels
                            ? 'Stop active tunnels before switching servers.'
                            : `Switch to ${entry.name}`
                        }
                        onClick={() => void handleSelectServer(entryRelay, entry.name)}
                      >
                        Select
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Edit ${entry.name}`}
                      onClick={() => openEditCustom(entry)}
                    >
                      <Pencil size={13} aria-hidden="true" />
                    </button>
                    {persistedInPrefs && !selected ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-label={`Remove ${entry.name}`}
                        onClick={() => onRemoveCustomRelay(entryRelay)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : null}

        {addingCustom ? (
          <form
            className="relay-flow-card"
            onSubmit={handleSubmitCustom}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !savingRelay) {
                e.stopPropagation()
                closeCustomForm()
              }
            }}
          >
            <div className="relay-flow-header">
              <Server size={15} aria-hidden="true" className="muted-icon" />
              <div>
                <h4 className="relay-flow-title">
                  {editingOriginal ? 'Edit Custom STCP Server' : 'Add Custom STCP Server'}
                </h4>
                <p className="relay-flow-desc">
                  Self-hosted FRPS servers require TLS and follow their owner’s authentication
                  rules.
                </p>
              </div>
            </div>

            <div className="field">
              <label htmlFor={nameId} className="field-label">
                {strings.relay.customNameLabel}
              </label>
              <input
                id={nameId}
                type="text"
                className="input"
                value={customName}
                maxLength={60}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={strings.relay.customNamePlaceholder}
                autoComplete="off"
                disabled={savingRelay}
              />
            </div>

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
                  disabled={savingRelay}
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
                  disabled={savingRelay}
                />
              </div>
            </div>

            {formError ? (
              <p role="alert" className="field-error">
                {formError}
              </p>
            ) : null}

            <div className="relay-form-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={closeCustomForm}
                disabled={savingRelay}
              >
                {strings.relay.cancelButton}
              </button>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={savingRelay}>
                {savingRelay ? strings.relay.savingButton : strings.relay.saveButton}
              </button>
            </div>
          </form>
        ) : null}
      </div>

      {!addingCustom && formError ? (
        <p role="alert" className="field-error">
          {formError}
        </p>
      ) : null}

      {snapshot.settingsError ? (
        <p className="field-error" role="alert">
          {snapshot.settingsError}
        </p>
      ) : null}

      {variant === 'settings' && relay ? (
        <RelayChecks
          key={`${relay.host}:${relay.port}`}
          snapshot={snapshot}
          elapsedSec={elapsedSec}
          onChanged={onChanged}
        />
      ) : null}
    </div>
  )
}
