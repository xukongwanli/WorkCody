import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Bookmark, Pencil, Plug, Trash2 } from 'lucide-react'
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
const sameRelay = (a: Relay, b: Relay | null) => a.host === b?.host && a.port === b.port
const directionLabel = (direction: Direction) => (direction === 'send' ? 'Send' : 'Receive')
const relayText = (relay: Relay) => relay.host + ':' + relay.port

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
          const active =
            sameRelay(profile.relay, snapshot.relay) &&
            snapshot.tunnels.find((t) => t.name === profile.name)
          return (
            <li key={profile.id} className="entity-row profile-row">
              <div className="entity-main">
                <strong className="entity-name">{profile.label}</strong>
                <span className="field-hint">
                  {directionLabel(profile.direction)} · {profile.name} · {relayText(profile.relay)}
                  {profile.localPort && ' · localhost:' + profile.localPort}
                </span>
              </div>
              <div className="profile-actions">
                <button
                  className="btn btn-ghost btn-sm"
                  aria-label={'Edit ' + profile.label}
                  title={titles.edit}
                  onClick={() => onAction({ mode: 'edit', profile })}
                >
                  <Pencil size={14} />
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  aria-label={'Forget ' + profile.label}
                  title={titles.forget}
                  onClick={() => onAction({ mode: 'forget', profile })}
                >
                  <Trash2 size={14} />
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={!!active}
                  title={active ? 'Stop the active tunnel with this name first.' : titles.reconnect}
                  onClick={() => onAction({ mode: 'reconnect', profile })}
                >
                  <Plug size={13} />
                  {active ? 'In use' : titles.reconnect}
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
  const { mode, profile } = action
  const [name, setName] = useState(profile.name.trim())
  const [label, setLabel] = useState('label' in profile ? profile.label : profile.name.trim())
  const [direction, setDirection] = useState(profile.direction)
  const [relay, setRelay] = useState(() =>
    'relay' in profile ? profile.relay : (snapshot.relay ?? snapshot.officialRelay),
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const editing = mode === 'save' || mode === 'edit'
  const different = !sameRelay(relay, snapshot.relay)
  const blocked =
    mode === 'reconnect' &&
    ((different && !!snapshot.tunnels.length) ||
      (direction === 'receive' && !snapshot.serviceReady) ||
      !snapshot.frpcAvailable)

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked) return
    const form = event.currentTarget
    setError('')
    setBusy(true)
    try {
      let message: string
      if (mode === 'forget') {
        await api.forgetProfile(action.profile.id)
        message = 'Saved connection removed. Existing tunnels and T3 links are unchanged.'
        await onChanged()
      } else if (mode === 'reconnect') {
        const field = form.elements.namedItem('secret') as HTMLInputElement
        const checked = validateTunnelSecret(field.value)
        if (!checked.ok) throw new Error(strings.validation.tunnelSecretInvalid)
        field.value = ''
        if (different) await onSaveRelay(relay)
        await onStartTunnel({
          direction,
          name,
          expectedRelay: relay,
          secret: checked.secret,
          servicePort: direction === 'receive' ? (snapshot.servicePort ?? undefined) : undefined,
        })
        message = 'Tunnel started. Check device reachability separately.'
      } else {
        const checked = validateTunnelName(name)
        if (!checked.ok) throw new Error(strings.validation.tunnelNameInvalid)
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
      setError(extractErrorMessage(err, 'Could not complete the request.'))
    } finally {
      setBusy(false)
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
          Relay · {relayText(relay)}
          {editing && different && snapshot.relay && (
            <button type="button" className="btn-link" onClick={() => setRelay(snapshot.relay!)}>
              Use selected relay
            </button>
          )}
        </div>
        {editing && (
          <p className="dialog-description">
            Only the name, direction and relay are saved. Changing a visitor’s tunnel name or relay may
            change its local port.
          </p>
        )}
        {mode === 'forget' && (
          <p className="dialog-description">
            Remove this shortcut? Active tunnels, reserved ports and T3 permissions stay in place.
          </p>
        )}
        {mode === 'reconnect' && (
          <>
            {different && (
              <p className="warn-text">
                This switches your selected relay. Stop any active tunnels before switching.
              </p>
            )}
            {blocked ? (
              <p className="warn-text">
                Check the local T3 service, tunnel client and relay before reconnecting.
              </p>
            ) : (
              <label className="field">
                STCP shared secret
                <input
                  className="input mono"
                  type="password"
                  name="secret"
                  autoComplete="off"
                  required
                  disabled={busy}
                />
                <span className="field-hint">
                  Used once. This starts only the tunnel and does not pair a device.
                </span>
              </label>
            )}
          </>
        )}
        {error && (
          <span className="field-error" role="alert">
            {error}
          </span>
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
            {busy
              ? 'Working…'
              : mode === 'edit'
                ? 'Save Changes'
                : mode === 'reconnect' && different
                  ? 'Switch & Reconnect'
                  : titles[mode]}
          </button>
        </div>
      </form>
    </dialog>
  )
}
