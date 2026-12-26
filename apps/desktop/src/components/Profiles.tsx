import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import {
  api,
  type Direction,
  type GuestAction,
  type Profile,
  type ProfileInput,
  type Relay,
  type Snapshot,
  type TunnelInput,
} from '../bridge.ts'
import {
  matchInvitationToSavedLegs,
  parseInvitation,
  parseStructuredTunnelName,
  regenerateReceiveCredential,
  type RegeneratedReceiveCredential,
} from '../invitation.ts'
import type { CustomRelay } from '../preferences.ts'
import { strings } from '../strings.ts'
import {
  copyPlainText,
  extractErrorMessage,
  sanitizeDisplayLabel,
  validateTunnelName,
  validateTunnelSecret,
} from '../utils.ts'
import {
  classifyStepFailure,
  evaluateReconnectBlocking,
  formatRelayDisplay,
  isOfficialRelay,
  resolveGuestState,
  sameRelay,
} from './connectionWizard.ts'
import './profiles.css'

export interface ReconnectLegTarget {
  name: string
  direction: Direction
  relay: Relay
  localPort: number | null
}

export type ProfileAction =
  | {
      mode: 'save'
      profile: {
        name: string
        direction: Direction
        label?: string
        relay?: Relay
      }
    }
  | {
      mode: 'edit'
      profiles: Profile[]
      displayName: string
    }
  | {
      mode: 'forget'
      profiles: Profile[]
      displayName: string
    }
  | {
      mode: 'reconnect'
      targets: ReconnectLegTarget[]
      displayName: string
    }
  | {
      mode: 'regenerate'
      tunnelName: string
      relay: Relay
      displayName: string
      activeTunnelId: string | null
      otherDirectionActive: boolean
    }

const directionLabel = (direction: Direction) =>
  direction === 'send' ? 'Send Tasks' : 'Receive Tasks'

interface EditorProps {
  action: ProfileAction
  snapshot: Snapshot
  elapsedSec: number
  customRelays: readonly CustomRelay[]
  close: () => void
  onChanged: () => Promise<Snapshot>
  onNotice: (msg: string) => void
  onGuestAccess: (action: GuestAction) => Promise<void>
  onStartTunnel: (input: TunnelInput) => Promise<Snapshot>
  onSaveRelay: (relay: Relay) => Promise<void>
}

export function ProfileEditor({
  action,
  snapshot,
  elapsedSec,
  customRelays,
  close,
  onChanged,
  onNotice,
  onGuestAccess,
  onStartTunnel,
  onSaveRelay,
}: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const secretRef = useRef<HTMLInputElement>(null)

  const singleEditProfile =
    action.mode === 'edit' && action.profiles.length === 1 ? action.profiles[0] : null
  const isLegacySingleEdit =
    Boolean(singleEditProfile) && !parseStructuredTunnelName(singleEditProfile!.name)

  const initialName =
    action.mode === 'save'
      ? action.profile.name.trim()
      : singleEditProfile
        ? singleEditProfile.name.trim()
        : ''
  const initialLabel =
    action.mode === 'save'
      ? (action.profile.label ?? action.profile.name).trim()
      : 'displayName' in action
        ? action.displayName
        : ''
  const initialDirection: Direction =
    action.mode === 'save'
      ? action.profile.direction
      : singleEditProfile
        ? singleEditProfile.direction
        : 'send'
  const initialRelay: Relay =
    action.mode === 'save'
      ? (action.profile.relay ?? snapshot.relay ?? snapshot.officialRelay)
      : action.mode === 'reconnect'
        ? action.targets[0].relay
        : action.mode === 'regenerate'
          ? action.relay
          : (action.profiles[0]?.relay ?? snapshot.relay ?? snapshot.officialRelay)

  const [name, setName] = useState(initialName)
  const [label, setLabel] = useState(initialLabel)
  const [direction, setDirection] = useState<Direction>(initialDirection)
  const [relay, setRelay] = useState<Relay>(initialRelay)
  const [showSecret, setShowSecret] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [guestBusy, setGuestBusy] = useState<GuestAction | null>(null)

  // Regenerate Receive credential transient state (held only until dialog closes)
  const [rotated, setRotated] = useState<RegeneratedReceiveCredential | null>(null)
  const [copiedRotated, setCopiedRotated] = useState(false)

  const differentRelay = !sameRelay(relay, snapshot.relay)

  const reconnectTargets = action.mode === 'reconnect' ? action.targets : []
  const reconnectHasStructured = reconnectTargets.some(
    (t) => parseStructuredTunnelName(t.name) !== null,
  )
  const reconnectNeedsReceive =
    action.mode === 'reconnect'
      ? reconnectTargets.some((t) => t.direction === 'receive')
      : action.mode === 'regenerate'

  const blocking =
    action.mode === 'reconnect' || (action.mode === 'regenerate' && !rotated)
      ? evaluateReconnectBlocking(relay, reconnectNeedsReceive, snapshot, elapsedSec)
      : null
  const blocked = Boolean(blocking)

  const officialGuest = isOfficialRelay(relay, snapshot.officialRelay)
    ? resolveGuestState(snapshot, elapsedSec, relay)
    : null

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

  const handleInlineGuestAction = async (guestAction: GuestAction) => {
    if (guestBusy || busy) return
    setError('')
    setGuestBusy(guestAction)
    try {
      if (differentRelay) await onSaveRelay(relay)
      await onGuestAccess(guestAction)
    } catch (err) {
      setError(extractErrorMessage(err, strings.errors.guestAccessFailed))
    } finally {
      setGuestBusy(null)
    }
  }

  const handleCopyRotated = async () => {
    if (!rotated) return
    const text = rotated.kind === 'invitation' ? rotated.invitation.token : rotated.secret
    const ok = await copyPlainText(text)
    if (ok) {
      setCopiedRotated(true)
      window.setTimeout(() => setCopiedRotated(false), 1800)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || blocked) return
    if (action.mode === 'regenerate' && rotated) {
      setRotated(null)
      close()
      return
    }

    const form = event.currentTarget
    setError('')
    setBusy(true)
    let secretsToRedact: string[] = []

    try {
      if (action.mode === 'forget') {
        for (const profile of action.profiles) {
          await api.forgetProfile(profile.id)
        }
        await onChanged()
        onNotice('Removed saved shortcut. Active STCP tunnels, reserved ports, and T3 Links are unchanged.')
        close()
        return
      }

      if (action.mode === 'save') {
        const checked = validateTunnelName(name)
        if (!checked.ok) {
          throw new Error(
            checked.reason === 'empty'
              ? strings.validation.tunnelNameRequired
              : strings.validation.tunnelNameInvalid,
          )
        }
        const cleanLabel = sanitizeDisplayLabel(label, 80) || checked.name
        await api.saveProfile({
          name: checked.name,
          label: cleanLabel,
          direction,
          relay,
        })
        await onChanged()
        onNotice('Saved connection shortcut without storing any secret.')
        close()
        return
      }

      if (action.mode === 'edit') {
        const cleanLabel = sanitizeDisplayLabel(label, 80)
        if (isLegacySingleEdit && singleEditProfile) {
          const checked = validateTunnelName(name)
          if (!checked.ok) {
            throw new Error(
              checked.reason === 'empty'
                ? strings.validation.tunnelNameRequired
                : strings.validation.tunnelNameInvalid,
            )
          }
          const input: ProfileInput = {
            id: singleEditProfile.id,
            name: checked.name,
            label: cleanLabel || checked.name,
            direction,
            relay,
          }
          await api.saveProfile(input)
        } else {
          for (const profile of action.profiles) {
            await api.saveProfile({
              id: profile.id,
              name: profile.name,
              label: cleanLabel || profile.name,
              direction: profile.direction,
              relay: profile.relay,
            })
          }
        }
        await onChanged()
        onNotice('Updated local display remark.')
        close()
        return
      }

      if (action.mode === 'regenerate') {
        if (!snapshot.serviceReady || snapshot.servicePort === null) {
          throw new Error(strings.validation.t3ServiceRequiredForReceive)
        }
        if (differentRelay) {
          await onSaveRelay(relay)
        }
        if (action.activeTunnelId && snapshot.tunnels.some((t) => t.id === action.activeTunnelId)) {
          await api.stopTunnel(action.activeTunnelId)
        }
        const nextCred = regenerateReceiveCredential({
          relay,
          tunnelName: action.tunnelName,
        })
        secretsToRedact = [
          nextCred.secret,
          ...(nextCred.kind === 'invitation' ? [nextCred.invitation.token] : []),
        ]
        await onStartTunnel({
          direction: 'receive',
          name: action.tunnelName,
          secret: nextCred.secret,
          expectedRelay: relay,
          servicePort: snapshot.servicePort,
        })
        setRotated(nextCred)
        onNotice(
          `Rotated shared secret for Receive tunnel "${action.tunnelName}". Copy and share the new invitation privately.`,
        )
        return
      }

      // action.mode === 'reconnect'
      const field = form.elements.namedItem('secret') as HTMLInputElement
      const rawInput = field.value.trim()
      field.value = ''
      setShowSecret(false)

      if (!rawInput) {
        throw new Error(strings.validation.tunnelSecretRequired)
      }
      secretsToRedact = [rawInput]

      let legsToStart: Array<{ name: string; direction: Direction; secret: string }> = []

      if (rawInput.startsWith('wc1.')) {
        const parsed = parseInvitation(rawInput)
        if (!parsed.ok) {
          throw new Error(parsed.message)
        }
        for (const leg of parsed.invitation.legs) {
          secretsToRedact.push(leg.secret)
        }
        const match = matchInvitationToSavedLegs(parsed.invitation, reconnectTargets)
        if (!match.ok) {
          throw new Error(match.message)
        }
        legsToStart = match.matched
      } else {
        if (reconnectTargets.length > 1) {
          throw new Error(
            'Paste the wc1. invitation to reconnect both directions at once, or reconnect a single direction from its card.',
          )
        }
        const checked = validateTunnelSecret(rawInput)
        if (!checked.ok) {
          throw new Error(
            checked.reason === 'empty'
              ? strings.validation.tunnelSecretRequired
              : strings.validation.tunnelSecretInvalid,
          )
        }
        legsToStart = [
          {
            name: reconnectTargets[0].name,
            direction: reconnectTargets[0].direction,
            secret: checked.secret,
          },
        ]
      }

      if (differentRelay) {
        await onSaveRelay(relay)
      }

      let startedCount = 0
      const failures: string[] = []
      for (const leg of legsToStart) {
        const existingActive = snapshot.tunnels.find((t) => t.name === leg.name)
        if (existingActive) {
          if (
            existingActive.direction === leg.direction &&
            (existingActive.status === 'running' || existingActive.status === 'reconnecting')
          ) {
            startedCount += 1
            continue
          }
          if (existingActive.status === 'failed' && existingActive.direction === leg.direction) {
            await api.stopTunnel(existingActive.id)
          }
        }
        try {
          await onStartTunnel({
            direction: leg.direction,
            name: leg.name,
            secret: leg.secret,
            expectedRelay: relay,
            servicePort:
              leg.direction === 'receive' ? (snapshot.servicePort ?? undefined) : undefined,
          })
          startedCount += 1
        } catch (legErr) {
          failures.push(
            `${directionLabel(leg.direction)}: ${extractErrorMessage(
              legErr,
              strings.errors.startTunnelFailed,
              secretsToRedact,
            )}`,
          )
        }
      }

      if (failures.length > 0) {
        throw new Error(failures.join(' · '))
      }

      onNotice(
        startedCount > 1
          ? `Reconnected ${startedCount} STCP tunnels for "${action.displayName}".`
          : `Reconnected STCP tunnel for "${action.displayName}".`,
      )
      close()
    } catch (err) {
      setError(
        extractErrorMessage(err, 'Could not complete the request.', secretsToRedact),
      )
      if (action.mode === 'reconnect') {
        window.setTimeout(() => secretRef.current?.focus(), 20)
      }
    } finally {
      secretsToRedact = []
      setBusy(false)
    }
  }

  const errorDiagnosis =
    error && (action.mode === 'reconnect' || action.mode === 'regenerate')
      ? classifyStepFailure('tunnel', error, snapshot.platform)
      : null

  const titleMap: Record<ProfileAction['mode'], string> = {
    save: 'Save Connection Shortcut',
    edit: 'Edit Connection Remark',
    forget: 'Forget Saved Shortcut',
    reconnect: 'Reconnect Tunnel',
    regenerate: rotated ? 'New Invitation Ready' : 'Regenerate Receive Invitation',
  }

  let submitLabel = titleMap[action.mode]
  if (busy) {
    submitLabel = 'Working…'
  } else if (action.mode === 'save') {
    submitLabel = 'Save Connection'
  } else if (action.mode === 'edit') {
    submitLabel = 'Save Changes'
  } else if (action.mode === 'forget') {
    submitLabel = 'Forget Shortcut'
  } else if (action.mode === 'regenerate') {
    submitLabel = rotated ? 'Done' : 'Stop & Regenerate'
  } else if (action.mode === 'reconnect') {
    submitLabel = differentRelay ? 'Switch Server & Reconnect' : 'Reconnect'
  }

  return (
    <dialog
      className="profile-editor"
      aria-labelledby="profile-title"
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) {
          setRotated(null)
          close()
        }
      }}
    >
      <form className="dialog-sheet" onSubmit={submit}>
        <h2 className="dialog-title" id="profile-title">
          {titleMap[action.mode]}
        </h2>

        {(action.mode === 'save' || action.mode === 'edit') && (
          <>
            <label className="field">
              <span className="field-label">Display Name</span>
              <input
                className="input"
                value={label}
                maxLength={80}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Teammate MacBook or Ubuntu Box"
                disabled={busy}
              />
            </label>

            {(action.mode === 'save' || isLegacySingleEdit) && (
              <>
                <label className="field">
                  <span className="field-label">STCP Tunnel Name</span>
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
                  <span className="field-label">Direction</span>
                  <select
                    className="input"
                    value={direction}
                    disabled={busy}
                    onChange={(e) => setDirection(e.target.value as Direction)}
                  >
                    <option value="send">Send Tasks · Local visitor</option>
                    <option value="receive">Receive Tasks · Forward local T3</option>
                  </select>
                </label>
              </>
            )}

            <div className="field-hint">
              Relay ·{' '}
              {formatRelayDisplay(relay, snapshot.officialRelay, snapshot.legacyRelay, customRelays)}
              {differentRelay && snapshot.relay && (action.mode === 'save' || isLegacySingleEdit) && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => setRelay(snapshot.relay!)}
                >
                  Use selected relay
                </button>
              )}
            </div>

            <p className="dialog-description">
              Only your local display name, tunnel ID, direction, and relay are saved—never
              invitations, shared secrets, relay tokens, or T3 pairing codes.
            </p>
          </>
        )}

        {action.mode === 'forget' && (
          <>
            <strong>{action.displayName}</strong>
            <p className="dialog-description">
              Remove {action.profiles.length > 1 ? 'these saved shortcuts' : 'this saved shortcut'}{' '}
              from WorkCody? Running STCP tunnels, reserved loopback ports, and T3 Code permissions
              remain untouched.
            </p>
          </>
        )}

        {action.mode === 'regenerate' && !rotated && (
          <>
            <strong>
              {action.displayName} · Receive Tasks ({action.tunnelName})
            </strong>
            <div className="profile-reconnect-box profile-reconnect-box-warn">
              <div className="profile-reconnect-heading">
                <ShieldAlert size={14} aria-hidden="true" />
                <span>Stops old forwarding &amp; invalidates previous secret</span>
              </div>
              <span>
                WorkCody will stop current forwarding on{' '}
                <code className="meta-code selectable">{action.tunnelName}</code>, disconnect any
                active sessions on this Receive direction, and start it with a fresh 32-byte secret.
                {action.otherDirectionActive
                  ? ' Your opposite Send tunnel stays connected.'
                  : ' Share the regenerated invitation privately with your teammate.'}
              </span>
            </div>
            {blocked && blocking ? <p className="warn-text">{blocking.message}</p> : null}
          </>
        )}

        {action.mode === 'regenerate' && rotated && (
          <>
            <div className="profile-reconnect-box profile-reconnect-box-ok">
              <div className="profile-reconnect-heading">
                <KeyRound size={14} aria-hidden="true" />
                <span>New Receive Credential Active</span>
              </div>
              <span>
                {rotated.kind === 'invitation'
                  ? 'Share this updated invitation privately with your teammate so their Send tunnel can reconnect. The previous secret can no longer connect.'
                  : 'Share this new 32-byte STCP secret privately with your teammate for this legacy tunnel name.'}
              </span>
            </div>

            <div className="field">
              <span className="field-label">
                {rotated.kind === 'invitation' ? 'Updated Invitation' : 'New STCP Shared Secret'}
              </span>
              <code className="meta-code invitation-preview-code selectable">
                {rotated.kind === 'invitation' ? rotated.invitation.token : rotated.secret}
              </code>
              <div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleCopyRotated()}
                >
                  {copiedRotated ? (
                    <>
                      <Check size={13} aria-hidden="true" />
                      <span>{strings.newLink.copiedInvitationButton}</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} aria-hidden="true" />
                      <span>
                        {rotated.kind === 'invitation'
                          ? strings.newLink.copyInvitationButton
                          : 'Copy New Secret'}
                      </span>
                    </>
                  )}
                </button>
              </div>
              <span className="field-hint">{strings.newLink.invitationPrivacyWarning}</span>
            </div>
          </>
        )}

        {action.mode === 'reconnect' && (
          <>
            <div>
              <strong>{action.displayName}</strong>
              <div className="field-hint">
                {formatRelayDisplay(
                  relay,
                  snapshot.officialRelay,
                  snapshot.legacyRelay,
                  customRelays,
                )}
                {' · '}
                {reconnectTargets.map((t) => `${directionLabel(t.direction)} (${t.name})`).join(' + ')}
              </div>
            </div>

            <div className="profile-reconnect-box">
              <span>
                {reconnectHasStructured
                  ? 'Paste your privately saved wc1. invitation (restores one or both directions on their reserved loopback ports), or enter a single tunnel’s shared secret.'
                  : 'Enter the original STCP shared secret for this saved tunnel. Reserved loopback ports and active T3 Links are preserved.'}
              </span>
            </div>

            {differentRelay && (
              <p className="warn-text">
                Reconnecting will switch your active relay server. Stop any running tunnels first.
              </p>
            )}

            {officialGuest && !officialGuest.canConnect && (
              <div className="profile-reconnect-box profile-reconnect-box-warn">
                <span>{officialGuest.detail}</span>
                <div className="step-error-actions">
                  {officialGuest.canClaim ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={Boolean(guestBusy)}
                      onClick={() => void handleInlineGuestAction('claim')}
                    >
                      {guestBusy === 'claim'
                        ? strings.relay.claimingGuest
                        : strings.relay.continueAsGuest}
                    </button>
                  ) : null}
                  {officialGuest.canRenew ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={Boolean(guestBusy)}
                      onClick={() => void handleInlineGuestAction('renew')}
                    >
                      <Clock size={12} aria-hidden="true" />
                      <span>
                        {guestBusy === 'renew'
                          ? strings.relay.renewingGuest
                          : strings.relay.renewAccess}
                      </span>
                    </button>
                  ) : null}
                  {officialGuest.canRefresh ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={Boolean(guestBusy)}
                      onClick={() => void handleInlineGuestAction('refresh')}
                    >
                      <RefreshCw
                        size={12}
                        className={guestBusy === 'refresh' ? 'spin' : ''}
                        aria-hidden="true"
                      />
                      <span>{strings.relay.refreshGuest}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            )}

            {blocked && blocking ? <p className="warn-text">{blocking.message}</p> : null}

            <div className="field">
              <label htmlFor="reconnect-secret-input" className="field-label">
                {reconnectHasStructured
                  ? 'Paste Invitation or STCP Shared Secret'
                  : 'STCP Shared Secret'}
              </label>
              <div className="secret-input-wrap">
                <input
                  ref={secretRef}
                  id="reconnect-secret-input"
                  className="input mono input-with-Reveal"
                  type={showSecret ? 'text' : 'password'}
                  name="secret"
                  placeholder={
                    reconnectHasStructured
                      ? 'wc1.… invitation or 32-byte tunnel secret'
                      : '16+ character original STCP secret'
                  }
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  required
                  disabled={busy || blocked}
                />
                <button
                  type="button"
                  className="secret-toggle"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? strings.newLink.hideSecret : strings.newLink.showSecret}
                  disabled={busy || blocked}
                >
                  {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <span className="field-hint">
                Used once in memory to start frpc and cleared immediately—never saved to disk.
              </span>
            </div>
          </>
        )}

        {error && (
          <div className="profile-error-box" role="alert">
            <span className="field-error">{error}</span>
            {errorDiagnosis ? <span>{errorDiagnosis.hint}</span> : null}
          </div>
        )}

        <div className="dialog-actions">
          {!(action.mode === 'regenerate' && rotated) ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            className={
              action.mode === 'forget' || (action.mode === 'regenerate' && !rotated)
                ? 'btn btn-danger'
                : 'btn btn-primary'
            }
            disabled={busy || (blocked && !(action.mode === 'regenerate' && rotated))}
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </dialog>
  )
}
