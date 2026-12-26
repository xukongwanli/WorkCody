import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Bookmark, Eye, EyeOff, Pencil, Plug, Trash2 } from 'lucide-react'
import {
  api,
  type Direction,
  type Profile,
  type ProfileInput,
  type Relay,
  type Snapshot,
  type TunnelInput,
} from '../bridge'
import { extractErrorMessage, validateTunnelName, validateTunnelSecret } from '../utils'
import { strings } from '../strings'
import {
  classifyStepFailure,
  formatAccessScopeLabel,
  formatCredentialMissingNotice,
  formatRelayDisplay,
  matchProfileState,
  sameRelay,
} from './connectionWizard'
import './profiles.css'

type Draft = Pick<Profile, 'direction' | 'name'>
export type ProfileAction =
  | { mode: 'save'; profile: Draft }
  | { mode: 'edit' | 'forget' | 'reconnect'; profile: Profile }

const titles = {
  save: 'Save Connection',
  edit: 'Edit Connection',
  forget: 'Forget Connection',
  reconnect: 'Reconnect',
}
const directionLabel = (direction: Direction) => (direction === 'send' ? 'Send' : 'Receive')

export function SavedConnections({
  snapshot,
  onAction,
}: {
  snapshot: Snapshot
  onAction: (action: ProfileAction) => void
}) {
  if (!snapshot.profiles.length) return null
  return (
    <section className="panel" aria-labelledby="saved-title">
      <div className="panel-title-row">
        <Bookmark size={15} />
        <h2 className="panel-title" id="saved-title">
          Saved Connections
        </h2>
        <span className="count-badge">{snapshot.profiles.length}</span>
      </div>
      <ul className="entity-list">
        {snapshot.profiles.map((profile) => {
          const state = matchProfileState(profile, snapshot)
          const active = state.activeTunnel
          const showGuidance =
            state.hasDirectionConflict ||
            Boolean(state.tunnelSummary?.isFailed) ||
            Boolean(state.tunnelSummary?.isReconnecting) ||
            (!active && (state.linkState === 'valid' || state.linkState === 'expired'))

          const canDirectReconnect =
            !active || (Boolean(state.tunnelSummary?.isFailed) && !state.hasDirectionConflict)

          let reconnectButtonLabel = titles.reconnect
          let reconnectButtonTitle = titles.reconnect
          if (active) {
            if (state.tunnelSummary?.isFailed && !state.hasDirectionConflict) {
              reconnectButtonLabel = 'Retry'
              reconnectButtonTitle = 'Replace the failed tunnel session and reconnect.'
            } else if (state.tunnelSummary?.isReconnecting) {
              reconnectButtonLabel = 'Reconnecting…'
              reconnectButtonTitle = 'WorkCody is automatically restoring this tunnel.'
            } else if (state.tunnelSummary?.status === 'starting') {
              reconnectButtonLabel = 'Starting…'
              reconnectButtonTitle = 'This tunnel is currently starting.'
            } else if (state.tunnelSummary?.isFailed) {
              reconnectButtonLabel = 'Failed'
              reconnectButtonTitle = 'Stop the failed tunnel in STCP Tunnels first, then reconnect.'
            } else {
              reconnectButtonLabel = 'In use'
              reconnectButtonTitle = 'Stop the active tunnel with this name first.'
            }
          }

          return (
            <li key={profile.id} className="entity-row profile-row">
              <div className="entity-main">
                <div className="entity-title-line">
                  <strong className="entity-name">{profile.label}</strong>
                  {state.tunnelSummary ? (
                    <span className={`pill ${state.tunnelSummary.pillClass}`}>
                      {state.tunnelSummary.label}
                    </span>
                  ) : null}
                  {state.linkState === 'valid' && state.linkedEnv ? (
                    <span
                      className="pill pill-ok profile-pill-truncate"
                      title={`Linked to ${state.linkedEnv.name} — skip pairing after reconnect`}
                    >
                      T3 Linked · {state.linkedEnv.name}
                    </span>
                  ) : null}
                  {state.linkState === 'expired' ? (
                    <span className="pill pill-warn">Link expired</span>
                  ) : null}
                </div>
                <span className="field-hint">
                  {directionLabel(profile.direction)} · {profile.name} · {state.relayDisplay}
                  {profile.localPort !== null && ` · 127.0.0.1:${profile.localPort}`}
                </span>
                {showGuidance ? (
                  <p
                    className={`profile-guidance ${
                      state.tunnelSummary?.isFailed || state.hasDirectionConflict
                        ? 'profile-guidance-err'
                        : ''
                    }`}
                  >
                    {state.guidance}
                  </p>
                ) : null}
              </div>
              <div className="profile-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={'Edit ' + profile.label}
                  title={titles.edit}
                  onClick={() => onAction({ mode: 'edit', profile })}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={'Forget ' + profile.label}
                  title={titles.forget}
                  onClick={() => onAction({ mode: 'forget', profile })}
                >
                  <Trash2 size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!canDirectReconnect}
                  title={reconnectButtonTitle}
                  onClick={() => onAction({ mode: 'reconnect', profile })}
                >
                  <Plug size={13} />
                  {reconnectButtonLabel}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

interface EditorProps {
  action: ProfileAction
  snapshot: Snapshot
  close: () => void
  onChanged: () => Promise<Snapshot>
  onNotice: (msg: string) => void
  onStartTunnel: (input: TunnelInput) => Promise<Snapshot>
  onSaveRelay: (relay: Relay) => Promise<void>
}

export function ProfileEditor({
  action,
  snapshot,
  close,
  onChanged,
  onNotice,
  onStartTunnel,
  onSaveRelay,
}: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const secretRef = useRef<HTMLInputElement>(null)
  const { mode, profile } = action
  const [name, setName] = useState(profile.name.trim())
  const [label, setLabel] = useState('label' in profile ? profile.label : profile.name.trim())
  const [direction, setDirection] = useState(profile.direction)
  const [relay, setRelay] = useState(() =>
    'relay' in profile ? profile.relay : (snapshot.relay ?? snapshot.officialRelay),
  )
  const [showSecret, setShowSecret] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const editing = mode === 'save' || mode === 'edit'
  const different = !sameRelay(relay, snapshot.relay)
  const reconnectState =
    action.mode === 'reconnect' ? matchProfileState(action.profile, snapshot) : null
  const blocked = Boolean(reconnectState?.blockedReason)

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => {
      if (secretRef.current) {
        secretRef.current.value = ''
      }
      node.close()
    }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked) return
    const form = event.currentTarget
    setError('')
    setBusy(true)
    let attemptedSecret = ''
    try {
      let message: string
      if (action.mode === 'forget') {
        await api.forgetProfile(action.profile.id)
        message = 'Saved connection removed. Existing tunnels and T3 links are unchanged.'
        await onChanged()
      } else if (action.mode === 'reconnect') {
        const field = form.elements.namedItem('secret') as HTMLInputElement
        const rawSecret = field.value
        attemptedSecret = rawSecret.trim()
        const checked = validateTunnelSecret(rawSecret)
        if (!checked.ok) {
          throw new Error(
            checked.reason === 'empty'
              ? strings.validation.tunnelSecretRequired
              : strings.validation.tunnelSecretInvalid,
          )
        }
        field.value = ''
        setShowSecret(false)
        if (!different) {
          const staleFailed = snapshot.tunnels.find(
            (t) => t.name === name && t.direction === direction && t.status === 'failed',
          )
          if (staleFailed) {
            await api.stopTunnel(staleFailed.id)
          }
        }
        if (different) await onSaveRelay(relay)
        const updated = await onStartTunnel({
          direction,
          name,
          expectedRelay: relay,
          secret: checked.secret,
          servicePort: direction === 'receive' ? (snapshot.servicePort ?? undefined) : undefined,
        })
        if (direction === 'send') {
          const validLink = updated.links.find(
            (l) => l.method === 'stcp' && l.tunnelName === name && !l.expired,
          )
          const expiredLink = updated.links.find(
            (l) => l.method === 'stcp' && l.tunnelName === name && l.expired,
          )
          if (validLink) {
            message = `Visitor tunnel "${name}" reconnected. Existing T3 link "${validLink.name}" is active—skip pairing and open T3 Code.`
          } else if (expiredLink) {
            message = `Visitor tunnel "${name}" reconnected. T3 session for "${expiredLink.name}" expired—unlink and pair with a new one-time code.`
          } else {
            message = `Visitor tunnel "${name}" started. Complete one-time T3 pairing if this machine is not linked yet.`
          }
        } else {
          message = `Receive tunnel "${name}" reconnected. Previously linked teammates can connect without a new pairing code.`
        }
      } else {
        const checked = validateTunnelName(name)
        if (!checked.ok) {
          throw new Error(
            checked.reason === 'empty'
              ? strings.validation.tunnelNameRequired
              : strings.validation.tunnelNameInvalid,
          )
        }
        const input: ProfileInput = {
          name: checked.name,
          label: label.trim() || checked.name,
          direction,
          relay,
        }
        if (action.mode === 'edit') input.id = action.profile.id
        await api.saveProfile(input)
        message = 'Connection saved without the shared secret.'
        await onChanged()
      }
      onNotice(message)
      close()
    } catch (err) {
      setError(
        extractErrorMessage(
          err,
          'Could not complete the request.',
          attemptedSecret ? [attemptedSecret] : [],
        ),
      )
      if (action.mode === 'reconnect') {
        window.setTimeout(() => secretRef.current?.focus(), 20)
      }
    } finally {
      attemptedSecret = ''
      setBusy(false)
    }
  }

  const errorDiagnosis =
    error && mode === 'reconnect' ? classifyStepFailure('tunnel', error, snapshot.platform) : null

  let submitLabel = titles[mode]
  if (busy) {
    submitLabel = 'Working…'
  } else if (mode === 'edit') {
    submitLabel = 'Save Changes'
  } else if (mode === 'reconnect') {
    if (error) {
      submitLabel = different ? 'Retry Switch & Reconnect' : 'Retry Reconnect'
    } else if (different) {
      submitLabel = 'Switch & Reconnect'
    }
  }

  return (
    <dialog
      className="profile-editor"
      aria-labelledby="profile-title"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <form className="dialog-sheet" onSubmit={submit}>
        <h2 className="dialog-title" id="profile-title">
          {titles[mode]}
        </h2>
        {editing ? (
          <>
            <label className="field">
              Display name
              <input
                className="input"
                value={label}
                maxLength={80}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Use tunnel name"
                disabled={busy}
              />
            </label>
            <label className="field">
              STCP tunnel name
              <input
                className="input mono"
                value={name}
                maxLength={64}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
                required
                disabled={busy}
              />
            </label>
            <label className="field">
              Direction
              <select
                className="input"
                value={direction}
                disabled={busy}
                onChange={(e) => setDirection(e.target.value as Direction)}
              >
                <option value="send">Send · Local visitor</option>
                <option value="receive">Receive · Host T3</option>
              </select>
            </label>
          </>
        ) : (
          <strong>
            {label} · {directionLabel(direction)} · {name}
          </strong>
        )}
        <div className="field-hint">
          Relay · {formatRelayDisplay(relay, snapshot.officialRelay, snapshot.legacyRelay)}
          {editing && different && snapshot.relay && (
            <button type="button" className="btn-link" onClick={() => setRelay(snapshot.relay!)}>
              Use selected relay
            </button>
          )}
        </div>
        {editing && (
          <p className="dialog-description">
            Only the name, direction, and relay are saved—never your relay credential, STCP shared
            secret, or T3 pairing code. Changing a visitor’s tunnel name or relay may change its
            local port.
          </p>
        )}
        {mode === 'forget' && (
          <p className="dialog-description">
            Remove this shortcut? Active tunnels, reserved ports and T3 permissions stay in place.
          </p>
        )}
        {mode === 'reconnect' && reconnectState && (
          <>
            {reconnectState.linkState === 'valid' && reconnectState.linkedEnv ? (
              <div className="profile-reconnect-box profile-reconnect-box-ok">
                <div className="profile-reconnect-heading">
                  <span>T3 Link Active — Skip Pairing</span>
                  <span className="pill pill-ok">
                    {formatAccessScopeLabel(reconnectState.linkedEnv.access)}
                  </span>
                </div>
                <span>
                  Linked to <strong>{reconnectState.linkedEnv.name}</strong>. Reconnecting restores{' '}
                  {reconnectState.visitorUrl ?? 'your local visitor port'} without needing a new
                  one-time T3 pairing code.
                </span>
              </div>
            ) : reconnectState.linkState === 'expired' && reconnectState.linkedEnv ? (
              <div className="profile-reconnect-box profile-reconnect-box-warn">
                <div className="profile-reconnect-heading">
                  <span>T3 Session Expired — Re-pair After Reconnect</span>
                </div>
                <span>
                  Start this visitor tunnel first, then unlink{' '}
                  <strong>{reconnectState.linkedEnv.name}</strong> and pair again with a fresh
                  one-time code.
                </span>
              </div>
            ) : direction === 'receive' ? (
              <div className="profile-reconnect-box">
                <span>
                  Forwards verified local T3
                  {snapshot.servicePort !== null ? ` (127.0.0.1:${snapshot.servicePort})` : ''}.
                  Teammates already linked to this device reconnect without a new pairing code.
                </span>
              </div>
            ) : (
              <div className="profile-reconnect-box">
                <span>
                  Restores visitor tunnel
                  {reconnectState.visitorUrl ? ` at ${reconnectState.visitorUrl}` : ''}. Complete
                  one-time T3 pairing afterward only if this machine is not linked yet.
                </span>
              </div>
            )}

            {reconnectState.isOfficialRelay && reconnectState.credentialState === 'missing' && (
              <p className="warn-text">
                {formatCredentialMissingNotice(snapshot.platform, reconnectState.isOfficialRelay)}
              </p>
            )}

            {different && (
              <p className="warn-text">
                This switches your selected relay. Stop any active tunnels before switching.
              </p>
            )}

            {blocked ? (
              <p className="warn-text">
                {reconnectState.blockedMessage ??
                  'Check the local T3 service, tunnel client and relay before reconnecting.'}
              </p>
            ) : (
              <div className="field">
                <label htmlFor="reconnect-secret-input" className="field-label">
                  STCP shared secret
                </label>
                <div className="secret-input-wrap">
                  <input
                    ref={secretRef}
                    id="reconnect-secret-input"
                    className="input mono input-with-Reveal"
                    type={showSecret ? 'text' : 'password'}
                    name="secret"
                    placeholder="16+ character shared STCP secret"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    required
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="secret-toggle"
                    onClick={() => setShowSecret((v) => !v)}
                    aria-label={
                      showSecret ? strings.newLink.hideSecret : strings.newLink.showSecret
                    }
                    disabled={busy}
                  >
                    {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <span className="field-hint">
                  Shared tunnel secret only (separate from your personal relay credential and T3
                  pairing code). Used once in memory and cleared immediately.
                </span>
              </div>
            )}
          </>
        )}
        {error && (
          <div className="profile-error-box" role="alert">
            <span className="field-error">{error}</span>
            {errorDiagnosis ? <span>{errorDiagnosis.hint}</span> : null}
          </div>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button
            type="submit"
            className={mode === 'forget' ? 'btn btn-danger' : 'btn btn-primary'}
            disabled={busy || blocked}
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
