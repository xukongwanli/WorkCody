import { useEffect, useId, useState, type FormEvent } from 'react'
import { Copy, Server } from 'lucide-react'
import type { Relay, Snapshot } from '../bridge'
import { strings } from '../strings'
import { copyPlainText, extractErrorMessage, validateRelayInput } from '../utils'

export interface RelaySectionProps {
  variant: 'sidebar' | 'flow'
  snapshot: Pick<Snapshot, 'relay' | 'officialRelay' | 'platform' | 'hkTokenPresent'>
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

export function RelaySection({ variant, snapshot, onSaveRelay, onSaved }: RelaySectionProps) {
  const { relay, officialRelay: official, platform, hkTokenPresent } = snapshot
  const hostId = useId()
  const portId = useId()

  const [editing, setEditing] = useState(false)
  const [host, setHost] = useState(relay?.host ?? '')
  const [port, setPort] = useState(relay ? String(relay.port) : '7000')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!editing) {
      setHost(relay?.host ?? '')
      setPort(relay ? String(relay.port) : '7000')
      setError(null)
    }
  }, [relay, editing])

  // In the STCP connection flow, show the form automatically ONLY when no relay is configured yet.
  const showForm = variant === 'flow' ? relay === null || editing : editing

  const handleOpenEdit = () => {
    setHost(relay?.host ?? '')
    setPort(relay ? String(relay.port) : '7000')
    setError(null)
    setEditing(true)
  }

  const handleCancel = () => {
    setHost(relay?.host ?? '')
    setPort(relay ? String(relay.port) : '7000')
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

  const isOfficial = relay?.host === official.host && relay.port === official.port
  const shortcut = (
    <button className="btn-link" type="button" disabled={saving} onClick={() => {
      setHost(official.host)
      setPort(String(official.port))
      setError(null)
    }}>{strings.relay.restore}</button>
  )

  if (variant === 'sidebar') {
    return (
      <div className="readiness-relay-block">
        <div className="readiness-row">
          <div className="readiness-row-main">
            <span
              className="status-dot status-dot-neutral"
              aria-hidden="true"
            />
            <div className="readiness-row-text">
              <span className="readiness-label">{strings.relay.label}</span>
              <span className={`readiness-value ${relay ? 'mono' : 'muted'}`}>
                {relay
                  ? isOfficial ? strings.relay.officialName : strings.relay.configuredValue(relay.host, relay.port)
                  : strings.relay.notConfigured}
              </span>
            </div>
          </div>
          {!showForm ? (
            <button
              type="button"
              className="btn-link"
              onClick={handleOpenEdit}
            >
              {relay ? strings.relay.editButton : strings.relay.setupButton}
            </button>
          ) : null}
        </div>

        {isOfficial && platform === 'linux' && !showForm && (
          <p className="readiness-hint">
            {hkTokenPresent ? strings.relay.tokenSaved : strings.relay.tokenMissing}
            {!hkTokenPresent && <code className="mono selectable setup-command">{strings.relay.setupCommand}</code>}
          </p>
        )}
        {showForm ? (
          <form
            className="relay-inline-form"
            onSubmit={handleSubmit}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !saving) {
                e.stopPropagation()
                handleCancel()
              }
            }}
          >
            {shortcut}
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
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={handleCancel}
                disabled={saving}
              >
                {strings.relay.cancelButton}
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                {saving ? strings.relay.savingButton : strings.relay.saveButton}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    )
  }

  // variant === 'flow'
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
      {isOfficial && (platform === 'linux'
        ? <LinuxRelayHelp key={String(hkTokenPresent)} present={hkTokenPresent === true} />
        : <p className="field-hint">{strings.relay.officialHint}</p>)}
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
