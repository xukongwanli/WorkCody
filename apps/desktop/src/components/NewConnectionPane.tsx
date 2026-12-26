import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bookmark,
  Check,
  ClipboardPaste,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  PlusCircle,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react'
import {
  api,
  type CollaborationMode,
  type Direction,
  type GuestAction,
  type LinkedEnvironment,
  type LinkInput,
  type Relay,
  type Snapshot,
  type TunnelInput,
  type VerifiedTunnel,
} from '../bridge.ts'
import {
  createInvitation,
  parseInvitation,
} from '../invitation.ts'
import type { CustomRelay, Preferences } from '../preferences.ts'
import { strings } from '../strings.ts'
import {
  copyPlainText,
  extractErrorMessage,
  readClipboardText,
  sanitizeDisplayLabel,
} from '../utils.ts'
import {
  buildPeerGroups,
  buildWizardSteps,
  classifyStepFailure,
  formatRelayDisplay,
  formatRelayName,
  getCredentialGuide,
  getRecommendedReconnectGroups,
  inspectJoinInvitation,
  isOfficialRelay,
  resolveGuestState,
  type VerificationRecord,
  type WizardEntryMode,
} from './connectionWizard.ts'
import type { ProfileAction, ReconnectLegTarget } from './Profiles'
import { ReceivePairingGuideCard } from './ReceivePairingGuideCard'
import { RelaySection } from './RelaySection'
import { SendTunnelPairingCard } from './SendTunnelPairingCard'
import './new-connection.css'

export interface NewConnectionPreset {
  entryMode?: WizardEntryMode
  collaborationMode?: CollaborationMode
}

export interface NewConnectionPaneProps {
  onProfile: (action: ProfileAction) => void
  defaults: Preferences
  snapshot: Snapshot
  elapsedSec: number
  customRelays: readonly CustomRelay[]
  verifications: Readonly<Record<string, VerificationRecord>>
  preset: NewConnectionPreset | null
  refreshing: boolean
  openingT3: boolean
  onConsumePreset: () => void
  onUpsertCustomRelay: (entry: CustomRelay) => void
  onRemoveCustomRelay: (relay: Relay) => void
  onGuestAccess: (action: GuestAction) => Promise<void>
  onSaveRelay: (relay: Relay) => Promise<void>
  onStartTunnel: (input: TunnelInput) => Promise<Snapshot>
  onVerifyTunnel: (tunnelId: string) => Promise<VerifiedTunnel | null>
  onLink: (input: LinkInput) => Promise<void>
  onRequestUnlink: (env: LinkedEnvironment) => void
  onOpenT3: () => void
  onRefresh: () => void
  onNotice: (message: string) => void
}

interface ActiveSessionLeg {
  name: string
  direction: Direction
  secret: string
  error: string | null
}

interface ActiveWizardSession {
  source: WizardEntryMode
  relay: Relay
  groupId: string
  localMode: CollaborationMode
  displayName: string
  shortcutWarning: boolean
  invitationToken: string | null
  legs: ActiveSessionLeg[]
}

function modeTitle(mode: CollaborationMode): string {
  if (mode === 'two-way') return strings.newLink.twoWayModeTitle
  if (mode === 'send') return strings.newLink.sendModeTitle
  return strings.newLink.receiveModeTitle
}

export function NewConnectionPane({
  defaults,
  onProfile,
  snapshot,
  elapsedSec,
  customRelays,
  verifications,
  preset,
  refreshing,
  openingT3,
  onConsumePreset,
  onUpsertCustomRelay,
  onRemoveCustomRelay,
  onGuestAccess,
  onSaveRelay,
  onStartTunnel,
  onVerifyTunnel,
  onLink,
  onRequestUnlink,
  onOpenT3,
  onRefresh,
  onNotice,
}: NewConnectionPaneProps) {
  const createRemarkId = useId()
  const joinInviteId = useId()
  const joinRemarkId = useId()

  const sendModeBtnRef = useRef<HTMLButtonElement | null>(null)
  const receiveModeBtnRef = useRef<HTMLButtonElement | null>(null)
  const twoWayModeBtnRef = useRef<HTMLButtonElement | null>(null)

  const [entryMode, setEntryMode] = useState<WizardEntryMode>('create')
  const [collabMode, setCollabMode] = useState<CollaborationMode>(defaults.direction)

  // Create Connection transient state
  const [createRemark, setCreateRemark] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Join Connection transient state (invitation held only in memory)
  const [invitationInput, setInvitationInput] = useState('')
  const [showInvitationInput, setShowInvitationInput] = useState(false)
  const [joinRemark, setJoinRemark] = useState('')
  const [trustUnknownRelay, setTrustUnknownRelay] = useState(false)
  const [confirmRelaySwitch, setConfirmRelaySwitch] = useState(false)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [joinGuestBusy, setJoinGuestBusy] = useState<GuestAction | null>(null)

  // Active post-tunnel session for sharing invitation, per-leg retry & T3 pairing
  const [session, setSession] = useState<ActiveWizardSession | null>(null)
  const [copiedInvite, setCopiedInvite] = useState(false)
  const [retryingLegName, setRetryingLegName] = useState<string | null>(null)
  const [linkedInSession, setLinkedInSession] = useState(false)

  useEffect(() => {
    if (!preset) return
    if (preset.entryMode) setEntryMode(preset.entryMode)
    if (preset.collaborationMode) setCollabMode(preset.collaborationMode)
    onConsumePreset()
  }, [preset, onConsumePreset])

  const clearTransientSecrets = () => {
    setInvitationInput('')
    setShowInvitationInput(false)
    setTrustUnknownRelay(false)
    setConfirmRelaySwitch(false)
    setSession(null)
    setCopiedInvite(false)
    setLinkedInSession(false)
    setCreateError(null)
    setJoinError(null)
  }

  // Clear transient secrets whenever selected relay changes externally.
  const selectedRelayKey = snapshot.relay ? `${snapshot.relay.host}:${snapshot.relay.port}` : 'none'
  const prevRelayKeyRef = useRef(selectedRelayKey)
  useEffect(() => {
    if (prevRelayKeyRef.current === selectedRelayKey) return
    prevRelayKeyRef.current = selectedRelayKey
    setCreateError(null)
    setSession(null)
    setCopiedInvite(false)
    setLinkedInSession(false)
    setTrustUnknownRelay(false)
    setConfirmRelaySwitch(false)
  }, [selectedRelayKey])

  const handleSwitchEntryMode = (next: WizardEntryMode) => {
    if (next === entryMode) return
    clearTransientSecrets()
    setEntryMode(next)
  }

  const allGroups = buildPeerGroups(snapshot, customRelays, verifications)
  const recommendedReconnect = getRecommendedReconnectGroups(allGroups)

  const currentGuestState = resolveGuestState(snapshot, elapsedSec, snapshot.relay)
  const credentialItems = getCredentialGuide(
    snapshot.platform,
    currentGuestState,
    snapshot.relay !== null,
  )

  // Parse Join invitation live
  const trimmedInvite = invitationInput.trim()
  const parsedInviteResult = trimmedInvite ? parseInvitation(trimmedInvite) : null
  const validJoinedInvite =
    parsedInviteResult && parsedInviteResult.ok ? parsedInviteResult.invitation : null
  const joinInspection = validJoinedInvite
    ? inspectJoinInvitation(validJoinedInvite, snapshot, customRelays)
    : null
  const joinTargetGuestState = validJoinedInvite
    ? resolveGuestState(snapshot, elapsedSec, validJoinedInvite.relay)
    : null

  // Active session send/receive tunnel resolution
  const sessionSendLeg = session?.legs.find((l) => l.direction === 'send') ?? null
  const sessionReceiveLeg = session?.legs.find((l) => l.direction === 'receive') ?? null
  const liveSendTunnel =
    sessionSendLeg &&
    (snapshot.tunnels.find(
      (t) => t.direction === 'send' && t.name === sessionSendLeg.name,
    ) ??
      null)
  const liveReceiveTunnel =
    sessionReceiveLeg &&
    (snapshot.tunnels.find(
      (t) => t.direction === 'receive' && t.name === sessionReceiveLeg.name,
    ) ??
      null)
  const sendVerification = liveSendTunnel ? (verifications[liveSendTunnel.id] ?? null) : null

  const createRelayReady =
    Boolean(snapshot.relay) &&
    snapshot.frpcAvailable &&
    (!isOfficialRelay(snapshot.relay, snapshot.officialRelay) || currentGuestState.canConnect)
  const createNeedsReceive = collabMode === 'receive' || collabMode === 'two-way'
  const createCanSubmit =
    createRelayReady && (!createNeedsReceive || (snapshot.serviceReady && snapshot.servicePort !== null))

  const hasSessionTunnelRunning = Boolean(
    (liveSendTunnel && liveSendTunnel.status === 'running') ||
      (liveReceiveTunnel && liveReceiveTunnel.status === 'running'),
  )
  const hasSessionLegError = Boolean(
    createError ||
      joinError ||
      session?.legs.some((l) => Boolean(l.error)) ||
      liveSendTunnel?.status === 'failed' ||
      liveReceiveTunnel?.status === 'failed',
  )
  const activeModeForSteps: CollaborationMode = session
    ? session.localMode
    : entryMode === 'join' && validJoinedInvite
      ? validJoinedInvite.joinerMode
      : collabMode

  const wizardSteps = buildWizardSteps({
    entryMode,
    collaborationMode: activeModeForSteps,
    relayReady: createRelayReady,
    invitationValid: Boolean(validJoinedInvite && !joinInspection?.directionConflictMessage),
    tunnelsStarted: Boolean(session && hasSessionTunnelRunning),
    tunnelError: hasSessionLegError,
    needsSendPairing: activeModeForSteps === 'send' || activeModeForSteps === 'two-way',
    sendVerified: sendVerification?.status === 'verified',
    sendLinkSkipped:
      sendVerification?.status === 'verified' && sendVerification.target.access !== null,
    sendLinked: linkedInSession,
    pairingError: sendVerification?.status === 'failed',
  })

  const saveShortcut = async (params: {
    label: string
    name: string
    direction: Direction
    relay: Relay
  }) => {
    const existing = snapshot.profiles.find(
      (p) =>
        p.relay.host === params.relay.host &&
        p.relay.port === params.relay.port &&
        p.direction === params.direction &&
        p.name === params.name,
    )
    if (existing) return true
    try {
      await api.saveProfile(params)
      return true
    } catch {
      return false
    }
  }

  const handleCreateInvitation = async (event: FormEvent) => {
    event.preventDefault()
    setCreateError(null)

    if (!snapshot.relay) {
      setCreateError(strings.validation.relayRequired)
      return
    }
    if (!snapshot.frpcAvailable) {
      setCreateError(strings.newLink.frpcMissingWarning)
      return
    }
    if (isOfficialRelay(snapshot.relay, snapshot.officialRelay) && !currentGuestState.canConnect) {
      setCreateError(currentGuestState.detail)
      return
    }
    if (createNeedsReceive && (!snapshot.serviceReady || snapshot.servicePort === null)) {
      setCreateError(strings.validation.t3ServiceRequiredForReceive)
      return
    }

    const relay = snapshot.relay
    const existingNames = [
      ...snapshot.tunnels.map((t) => t.name),
      ...snapshot.profiles.map((p) => p.name),
    ]
    setCreating(true)
    try {
      // Register the proxy first. A name conflict can then be retried without
      // changing any active visitor, reserved port or shared invitation.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const created = createInvitation({ relay, mode: collabMode, existingNames })
        const secrets = [created.token, ...created.legs.map((leg) => leg.secret)]
        const displayName = sanitizeDisplayLabel(createRemark, 80) || `Peer ${created.groupId.slice(0, 8)}`
        const legs: ActiveSessionLeg[] = []
        let conflict = false
        for (const leg of [...created.legs].reverse()) {
          const { name, creatorDirection: direction, secret } = leg
          try {
            await onStartTunnel({
              direction, name, secret, expectedRelay: relay,
              servicePort: direction === 'receive' ? snapshot.servicePort ?? undefined : undefined,
            })
            legs.push({ name, direction, secret, error: null })
          } catch (err) {
            const error = extractErrorMessage(err, strings.errors.startTunnelFailed, secrets)
            if (!legs.length && attempt < 2 && /owns this tunnel|already reserved|name conflict/i.test(error)) {
              existingNames.push(name)
              conflict = true
              break
            }
            legs.push({ name, direction, secret, error })
          }
        }
        if (conflict) continue
        if (legs.every((leg) => leg.error)) {
          setCreateError(legs[0]?.error ?? strings.errors.startTunnelFailed)
          return
        }
        let shortcutWarning = false
        for (const { name, direction } of legs) {
          if (!(await saveShortcut({ label: displayName, name, direction, relay }))) shortcutWarning = true
        }
        onRefresh()
        setSession({
          source: 'create', relay, groupId: created.groupId, localMode: collabMode,
          displayName, shortcutWarning, invitationToken: created.token, legs,
        })
        setLinkedInSession(false)
        onNotice('Invitation created. Copy and share it privately with your teammate.')
        return
      }
    } catch (err) {
      setCreateError(extractErrorMessage(err, strings.errors.startTunnelFailed))
    } finally {
      setCreating(false)
    }
  }

  const handlePasteFromClipboard = async () => {
    const clip = await readClipboardText()
    if (clip !== null && clip.trim()) {
      setInvitationInput(clip.trim())
      setTrustUnknownRelay(false)
      setConfirmRelaySwitch(false)
      setJoinError(null)
    }
  }

  const handleJoinInlineGuest = async (action: GuestAction) => {
    if (!validJoinedInvite || joinGuestBusy || !joinInspection?.isOfficialRelay) return
    if (!joinInspection.relayMatchesCurrent && (!confirmRelaySwitch || joinInspection.requiresStopBeforeSwitch)) {
      setJoinError('Confirm the switch to Hong Kong before requesting Guest access.')
      return
    }
    setJoinError(null)
    setJoinGuestBusy(action)
    try {
      if (
        !joinInspection?.relayMatchesCurrent &&
        !joinInspection?.requiresStopBeforeSwitch
      ) {
        await onSaveRelay(validJoinedInvite.relay)
      }
      await onGuestAccess(action)
    } catch (err) {
      setJoinError(extractErrorMessage(err, strings.errors.guestAccessFailed))
    } finally {
      setJoinGuestBusy(null)
    }
  }

  const handleJoinConnection = async (event: FormEvent) => {
    event.preventDefault()
    setJoinError(null)

    if (!validJoinedInvite || !joinInspection) {
      setJoinError(parsedInviteResult && !parsedInviteResult.ok ? parsedInviteResult.message : 'Paste a valid WorkCody invitation.')
      return
    }
    if (joinInspection.directionConflictMessage) {
      setJoinError(joinInspection.directionConflictMessage)
      return
    }
    if (!snapshot.frpcAvailable) {
      setJoinError(strings.newLink.frpcMissingWarning)
      return
    }
    if (joinInspection.requiresStopBeforeSwitch) {
      setJoinError('Stop active STCP tunnels on your current server before switching to the invitation’s relay.')
      return
    }
    if (!joinInspection.relayMatchesCurrent) {
      if (!joinInspection.isKnownRelay && !trustUnknownRelay) {
        setJoinError('Confirm that you trust this custom relay server before switching to it.')
        return
      }
      if (joinInspection.isKnownRelay && !confirmRelaySwitch) {
        setJoinError('Confirm switching to the invitation’s relay server before joining.')
        return
      }
    }
    if (joinInspection.isOfficialRelay && joinTargetGuestState && !joinTargetGuestState.canConnect) {
      setJoinError(joinTargetGuestState.detail)
      return
    }
    if (joinInspection.needsLocalT3Start) {
      setJoinError(strings.validation.t3ServiceRequiredForReceive)
      return
    }

    setJoining(true)
    const secrets = [trimmedInvite, ...validJoinedInvite.legs.map((l) => l.secret)]
    const cleanRemark =
      sanitizeDisplayLabel(joinRemark, 80) || `Peer ${validJoinedInvite.groupId.slice(0, 8)}`

    try {
      if (!joinInspection.relayMatchesCurrent) {
        await onSaveRelay(validJoinedInvite.relay)
        if (!joinInspection.isKnownRelay) {
          onUpsertCustomRelay({
            name: validJoinedInvite.relay.host,
            host: validJoinedInvite.relay.host,
            port: validJoinedInvite.relay.port,
          })
        }
      }

      const sessionLegs: ActiveSessionLeg[] = []
      let startedAny = false

      for (const leg of validJoinedInvite.legs) {
        const existingTunnel = snapshot.tunnels.find((t) => t.name === leg.name)
        if (existingTunnel) {
          if (
            existingTunnel.direction === leg.localDirection &&
            existingTunnel.status === 'running'
          ) {
            startedAny = true
            sessionLegs.push({
              name: leg.name,
              direction: leg.localDirection,
              secret: leg.secret,
              error: null,
            })
            continue
          }
          await api.stopTunnel(existingTunnel.id)
        }

        try {
          await onStartTunnel({
            direction: leg.localDirection,
            name: leg.name,
            secret: leg.secret,
            expectedRelay: validJoinedInvite.relay,
            servicePort:
              leg.localDirection === 'receive' ? (snapshot.servicePort ?? undefined) : undefined,
          })
          startedAny = true
          sessionLegs.push({
            name: leg.name,
            direction: leg.localDirection,
            secret: leg.secret,
            error: null,
          })
        } catch (err) {
          sessionLegs.push({
            name: leg.name,
            direction: leg.localDirection,
            secret: leg.secret,
            error: extractErrorMessage(err, strings.errors.startTunnelFailed, secrets),
          })
        }
      }

      if (!startedAny) {
        const firstErr = sessionLegs.find((l) => l.error)?.error ?? strings.errors.startTunnelFailed
        setJoinError(firstErr)
        return
      }

      let shortcutWarning = false
      for (const leg of validJoinedInvite.legs) {
        if (!(await saveShortcut({
          label: cleanRemark, name: leg.name, direction: leg.localDirection, relay: validJoinedInvite.relay,
        }))) shortcutWarning = true
      }
      onRefresh()
      // Clear raw pasted invitation from input once tunnels start
      setInvitationInput('')
      setShowInvitationInput(false)
      setSession({
        source: 'join',
        relay: validJoinedInvite.relay,
        groupId: validJoinedInvite.groupId,
        localMode: validJoinedInvite.joinerMode,
        displayName: cleanRemark,
        shortcutWarning,
        invitationToken: null,
        legs: sessionLegs,
      })
      setLinkedInSession(false)
      onNotice('Joined STCP connection. Verify peer T3 reachability and permissions below.')
    } catch (err) {
      setJoinError(extractErrorMessage(err, strings.errors.startTunnelFailed, secrets))
    } finally {
      setJoining(false)
    }
  }

  const handleRetrySessionLeg = async (leg: ActiveSessionLeg) => {
    if (!session || retryingLegName) return
    setRetryingLegName(leg.name)
    try {
      const existingFailed = snapshot.tunnels.find(
        (t) => t.name === leg.name && t.direction === leg.direction && t.status === 'failed',
      )
      if (existingFailed) {
        await api.stopTunnel(existingFailed.id)
      }
      await onStartTunnel({
        direction: leg.direction,
        name: leg.name,
        secret: leg.secret,
        expectedRelay: session.relay,
        servicePort: leg.direction === 'receive' ? (snapshot.servicePort ?? undefined) : undefined,
      })
      setSession((prev) =>
        prev
          ? {
              ...prev,
              legs: prev.legs.map((item) =>
                item.name === leg.name ? { ...item, error: null } : item,
              ),
            }
          : null,
      )
    } catch (err) {
      const msg = extractErrorMessage(err, strings.errors.startTunnelFailed, [leg.secret])
      setSession((prev) =>
        prev
          ? {
              ...prev,
              legs: prev.legs.map((item) =>
                item.name === leg.name ? { ...item, error: msg } : item,
              ),
            }
          : null,
      )
    } finally {
      setRetryingLegName(null)
    }
  }

  const handleCopyCreatedInvitation = async () => {
    if (!session?.invitationToken) return
    const ok = await copyPlainText(session.invitationToken)
    if (ok) {
      setCopiedInvite(true)
      window.setTimeout(() => setCopiedInvite(false), 1800)
    }
  }

  const buildReconnectTargets = (group: (typeof recommendedReconnect)[number]): ReconnectLegTarget[] => {
    if (!group.relay) return []
    const targets: ReconnectLegTarget[] = []
    if (group.sendLeg && (!group.sendLeg.tunnel || group.sendLeg.tunnel.status === 'failed')) {
      targets.push({
        name: group.sendLeg.name,
        direction: 'send',
        relay: group.relay,
        localPort: group.sendLeg.localPort,
      })
    }
    if (group.receiveLeg && (!group.receiveLeg.tunnel || group.receiveLeg.tunnel.status === 'failed')) {
      targets.push({
        name: group.receiveLeg.name,
        direction: 'receive',
        relay: group.relay,
        localPort: null,
      })
    }
    return targets
  }

  const createDiagnosis = createError
    ? classifyStepFailure('tunnel', createError, snapshot.platform)
    : null
  const joinDiagnosis = joinError
    ? classifyStepFailure('tunnel', joinError, snapshot.platform)
    : null

  return (
    <div className="pane-stack">
      {recommendedReconnect.length > 0 ? (
        <section
          className="panel reconnect-priority-panel"
          aria-labelledby="priority-reconnect-heading"
        >
          <div className="panel-heading-group">
            <div className="panel-title-row">
              <Bookmark size={15} aria-hidden="true" />
              <h3 id="priority-reconnect-heading" className="panel-title">
                Saved Connections — Reconnect First
              </h3>
              <span className="count-badge">{recommendedReconnect.length}</span>
            </div>
            <p className="panel-subtitle">
              Reconnect an existing teammate on its reserved loopback port. Valid T3 Links skip
              pairing automatically.
            </p>
          </div>

          <ul className="entity-list" role="list">
            {recommendedReconnect.map((group) => {
              const targets = buildReconnectTargets(group)
              return (
                <li key={group.key} className="entity-row reconnect-shortcut-row">
                  <div className="entity-main">
                    <div className="entity-title-line">
                      <strong className="entity-name">{group.displayName}</strong>
                      <span className="direction-tag">
                        {group.mode === 'two-way'
                          ? 'Two-way'
                          : group.mode === 'send'
                            ? 'Send Tasks'
                            : 'Receive Tasks'}
                      </span>
                      {group.sendLeg?.linkState === 'valid' && group.sendLeg.linkedEnv ? (
                        <span className="pill pill-ok wizard-truncate-pill">
                          T3 Linked · {group.sendLeg.linkedEnv.name}
                        </span>
                      ) : null}
                    </div>
                    <span className="field-hint">
                      {group.relayName}
                      {group.shortId
                        ? ` · Group ${group.shortId}`
                        : ` · ${group.profiles[0]?.name}`}
                    </span>
                  </div>

                  <div className="reconnect-shortcut-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        onProfile({
                          mode: 'reconnect',
                          targets,
                          displayName: group.displayName,
                        })
                      }
                    >
                      <Plug size={13} aria-hidden="true" />
                      <span>Reconnect…</span>
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <section className="panel">
        <div className="wizard-header-row">
          <div className="panel-header-simple">
            <h2 className="panel-title">{strings.newLink.heading}</h2>
            <p className="panel-subtitle">{strings.newLink.subheading}</p>
          </div>
        </div>

        <div
          role="radiogroup"
          aria-label="New connection mode"
          className="entry-mode-grid"
        >
          <button
            id="mode-create"
            type="button"
            role="radio"
            aria-checked={entryMode === 'create'}
            className={`choice-card ${entryMode === 'create' ? 'choice-card-active' : ''}`}
            onClick={() => handleSwitchEntryMode('create')}
          >
            <div className="choice-card-top">
              <span className="choice-icon" aria-hidden="true">
                <PlusCircle size={15} />
              </span>
              <span className="direction-tag">Private STCP</span>
            </div>
            <span className="choice-title">{strings.newLink.createEntryTitle}</span>
            <span className="choice-body">{strings.newLink.createEntryBody}</span>
          </button>

          <button
            id="mode-join"
            type="button"
            role="radio"
            aria-checked={entryMode === 'join'}
            className={`choice-card ${entryMode === 'join' ? 'choice-card-active' : ''}`}
            onClick={() => handleSwitchEntryMode('join')}
          >
            <div className="choice-card-top">
              <span className="choice-icon" aria-hidden="true">
                <ClipboardPaste size={15} />
              </span>
              <span className="direction-tag">Paste Invitation</span>
            </div>
            <span className="choice-title">{strings.newLink.joinEntryTitle}</span>
            <span className="choice-body">{strings.newLink.joinEntryBody}</span>
          </button>
        </div>

        <ol className="wizard-steps" aria-label="Connection setup steps">
          {wizardSteps.map((step) => (
            <li
              key={step.id}
              className={`wizard-step wizard-step-${step.status}`}
              aria-current={step.status === 'active' ? 'step' : undefined}
            >
              <span className="wizard-step-badge" aria-hidden="true">
                {step.status === 'done' || step.status === 'skipped'
                  ? '✓'
                  : step.status === 'error'
                    ? '!'
                    : step.number}
              </span>
              <span className="wizard-step-copy">
                <span className="wizard-step-title">{step.title}</span>
                <span className="wizard-step-detail">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>

        <details className="credential-disclosure">
          <summary className="credential-summary">
            <span className="credential-summary-main">
              <KeyRound size={13} aria-hidden="true" className="callout-icon" />
              <span>Relay authorization, connection invitation and T3 pairing code</span>
            </span>
            <span className="credential-summary-hint">Three independent layers</span>
          </summary>
          <div className="credential-cards">
            {credentialItems.map((item) => (
              <div key={item.id} className="credential-card">
                <div className="credential-card-top">
                  <span className="direction-tag">{item.badge}</span>
                  {item.statusLabel ? (
                    <span
                      className={`pill ${
                        item.statusTone === 'ok'
                          ? 'pill-ok'
                          : item.statusTone === 'warn'
                            ? 'pill-warn'
                            : 'pill-neutral'
                      }`}
                    >
                      {item.statusLabel}
                    </span>
                  ) : null}
                </div>
                <span className="credential-card-title">{item.title}</span>
                <p className="credential-card-holder">{item.holder}</p>
                <p className="credential-card-body">{item.purpose}</p>
                <p className="credential-card-rule">{item.storageRule}</p>
              </div>
            ))}
          </div>
        </details>
      </section>

      {!session && entryMode === 'create' ? (
        <section className="panel" aria-label="Create Connection">
          <div className="step-heading-row">
            <h3 className="step-title">1. Choose Collaboration Direction</h3>
          </div>

          <div
            role="radiogroup"
            aria-label={strings.newLink.modeGroupLabel}
            className="direction-grid direction-grid-three"
            onKeyDown={(e) => {
              const order: CollaborationMode[] = ['send', 'receive', 'two-way']
              const refs = [sendModeBtnRef, receiveModeBtnRef, twoWayModeBtnRef]
              const idx = order.indexOf(collabMode)
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault()
                const next = (idx + 1) % order.length
                setCollabMode(order[next])
                refs[next].current?.focus()
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault()
                const prev = (idx + order.length - 1) % order.length
                setCollabMode(order[prev])
                refs[prev].current?.focus()
              }
            }}
          >
            <button
              ref={sendModeBtnRef}
              type="button"
              role="radio"
              aria-checked={collabMode === 'send'}
              tabIndex={collabMode === 'send' ? 0 : -1}
              className={`choice-card ${collabMode === 'send' ? 'choice-card-active' : ''}`}
              onClick={() => setCollabMode('send')}
            >
              <div className="choice-card-top">
                <span className="choice-icon" aria-hidden="true">
                  <ArrowUpRight size={15} />
                </span>
                <span className="direction-tag">{strings.newLink.sendModeBadge}</span>
              </div>
              <span className="choice-title">{strings.newLink.sendModeTitle}</span>
              <span className="choice-body">{strings.newLink.sendModeBody}</span>
            </button>

            <button
              ref={receiveModeBtnRef}
              type="button"
              role="radio"
              aria-checked={collabMode === 'receive'}
              tabIndex={collabMode === 'receive' ? 0 : -1}
              className={`choice-card ${collabMode === 'receive' ? 'choice-card-active' : ''}`}
              onClick={() => setCollabMode('receive')}
            >
              <div className="choice-card-top">
                <span className="choice-icon" aria-hidden="true">
                  <ArrowDownLeft size={15} />
                </span>
                <span className="direction-tag">{strings.newLink.receiveModeBadge}</span>
              </div>
              <span className="choice-title">{strings.newLink.receiveModeTitle}</span>
              <span className="choice-body">{strings.newLink.receiveModeBody}</span>
            </button>

            <button
              ref={twoWayModeBtnRef}
              type="button"
              role="radio"
              aria-checked={collabMode === 'two-way'}
              tabIndex={collabMode === 'two-way' ? 0 : -1}
              className={`choice-card ${collabMode === 'two-way' ? 'choice-card-active' : ''}`}
              onClick={() => setCollabMode('two-way')}
            >
              <div className="choice-card-top">
                <span className="choice-icon" aria-hidden="true">
                  <ArrowLeftRight size={15} />
                </span>
                <span className="direction-tag">{strings.newLink.twoWayModeBadge}</span>
              </div>
              <span className="choice-title">{strings.newLink.twoWayModeTitle}</span>
              <span className="choice-body">{strings.newLink.twoWayModeBody}</span>
            </button>
          </div>

          <div className="step-block step-block-divider">
            <div className="step-heading-row">
              <h3 className="step-title">2. Select Relay Server &amp; Check Readiness</h3>
            </div>

            {!snapshot.frpcAvailable ? (
              <div role="alert" className="inline-alert inline-alert-warn">
                <span>{strings.newLink.frpcMissingWarning}</span>
              </div>
            ) : null}

            <RelaySection
              variant="flow"
              snapshot={snapshot}
              elapsedSec={elapsedSec}
              customRelays={customRelays}
              onUpsertCustomRelay={onUpsertCustomRelay}
              onRemoveCustomRelay={onRemoveCustomRelay}
              onGuestAccess={onGuestAccess}
              onSaveRelay={onSaveRelay}
              onSaved={onNotice}
            />

            {createNeedsReceive ? (
              <div
                className={`service-status-banner ${
                  snapshot.serviceReady ? 'service-status-ok' : 'service-status-warn'
                }`}
              >
                <div className="service-status-text">
                  <span
                    className={`status-dot ${
                      snapshot.serviceReady ? 'status-dot-ok' : 'status-dot-warn'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="selectable">
                    {snapshot.serviceReady
                      ? strings.newLink.receiveReadyText(snapshot.servicePort)
                      : strings.newLink.receiveNotReadyText}
                  </span>
                </div>
                <div className="service-status-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onRefresh}
                    disabled={refreshing}
                  >
                    <RefreshCw
                      size={12}
                      className={refreshing ? 'spin' : ''}
                      aria-hidden="true"
                    />
                    <span>{strings.newLink.recheckButton}</span>
                  </button>
                  {!snapshot.serviceReady ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={onOpenT3}
                      disabled={openingT3}
                    >
                      <span>{strings.toolbar.openT3}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <form className="step-block step-block-divider" onSubmit={handleCreateInvitation}>
            <div className="step-heading-row">
              <h3 className="step-title">3. Optional Note &amp; Create Invitation</h3>
            </div>

            <div className="field">
              <label htmlFor={createRemarkId} className="field-label">
                {strings.newLink.displayNameLabel}
              </label>
              <input
                id={createRemarkId}
                type="text"
                name="displayName"
                className="input"
                maxLength={80}
                value={createRemark}
                onChange={(e) => setCreateRemark(e.target.value)}
                placeholder={strings.newLink.displayNamePlaceholder}
                autoComplete="off"
                disabled={creating}
              />
              <span className="field-hint">{strings.newLink.displayNameHint}</span>
            </div>

            {createError && createDiagnosis ? (
              <div role="alert" className="step-error-card">
                <div className="step-error-top">
                  <span className="step-error-msg">{createDiagnosis.message}</span>
                </div>
                <p className="step-error-hint">{createDiagnosis.hint}</p>
              </div>
            ) : null}

            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={creating || !createCanSubmit}
              >
                <KeyRound size={14} aria-hidden="true" />
                <span>
                  {creating
                    ? strings.newLink.creatingInvitationButton
                    : strings.newLink.createInvitationButton}
                </span>
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {!session && entryMode === 'join' ? (
        <section className="panel" aria-label="Join Connection">
          <form className="subform-stack" onSubmit={handleJoinConnection}>
            <div className="step-heading-row">
              <h3 className="step-title">1. Paste Teammate’s Invitation</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handlePasteFromClipboard()}
                disabled={joining}
              >
                <ClipboardPaste size={13} aria-hidden="true" />
                <span>{strings.newLink.pasteClipboardButton}</span>
              </button>
            </div>

            <div className="field">
              <label htmlFor={joinInviteId} className="field-label">
                {strings.newLink.pasteInvitationLabel}
              </label>
              <div className="secret-input-wrap">
                <input
                  id={joinInviteId}
                  name="invitation"
                  type={showInvitationInput ? 'text' : 'password'}
                  className="input mono input-with-Reveal"
                  value={invitationInput}
                  onChange={(e) => {
                    setInvitationInput(e.target.value)
                    setTrustUnknownRelay(false)
                    setConfirmRelaySwitch(false)
                    setJoinError(null)
                  }}
                  placeholder={strings.newLink.pasteInvitationPlaceholder}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={joining}
                />
                <button
                  type="button"
                  className="secret-toggle"
                  onClick={() => setShowInvitationInput((v) => !v)}
                  aria-label={
                    showInvitationInput ? strings.newLink.hideSecret : strings.newLink.showSecret
                  }
                  disabled={joining}
                >
                  {showInvitationInput ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <span className="field-hint">
                Validated locally in memory. Never contains relay tokens or T3 pairing codes.
              </span>
            </div>

            {parsedInviteResult && !parsedInviteResult.ok ? (
              <div role="alert" className="step-error-card">
                <span className="step-error-msg">{parsedInviteResult.message}</span>
                <div className="step-error-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setInvitationInput('')}
                  >
                    <X size={12} aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>
            ) : null}

            {validJoinedInvite && joinInspection ? (
              <div className="step-block step-block-divider">
                <div className="step-heading-row">
                  <h3 className="step-title">2. Review Server, Direction &amp; Local Exposure</h3>
                  <span className="pill pill-accent">
                    {modeTitle(validJoinedInvite.joinerMode)}
                  </span>
                </div>

                <dl className="join-review-grid">
                  <div className="join-review-item">
                    <dt>Relay Server</dt>
                    <dd>
                      <Server size={13} aria-hidden="true" className="muted-icon" />
                      <strong>
                        {formatRelayName(
                          validJoinedInvite.relay,
                          snapshot.officialRelay,
                          snapshot.legacyRelay,
                          customRelays,
                        )}
                      </strong>
                      {!joinInspection.isOfficialRelay ? (
                        <code className="meta-code selectable">
                          {validJoinedInvite.relay.host}:{validJoinedInvite.relay.port}
                        </code>
                      ) : null}
                    </dd>
                  </div>

                  <div className="join-review-item">
                    <dt>Your Role on This Device</dt>
                    <dd>
                      <strong>{modeTitle(validJoinedInvite.joinerMode)}</strong>
                      <span className="muted">
                        ({validJoinedInvite.legs.map((l) => `${l.localDirection}: ${l.name}`).join(' · ')})
                      </span>
                    </dd>
                  </div>

                  <div className="join-review-item join-review-item-wide">
                    <dt>Service Exposed by This Device</dt>
                    <dd>
                      {joinInspection.exposesLocalT3 ? (
                        <span>
                          Forwards verified local T3 loopback service
                          {snapshot.serviceReady && snapshot.servicePort !== null
                            ? ` (127.0.0.1:${snapshot.servicePort})`
                            : ' (start T3 Code below)'}{' '}
                          to holders of this invitation. T3 pairing is still required before tasks
                          can run.
                        </span>
                      ) : (
                        <span>
                          None — opens a local-only STCP visitor port on 127.0.0.1. No local
                          service on this device is exposed.
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>

                {joinInspection.directionConflictMessage ? (
                  <div role="alert" className="step-error-card">
                    <span className="step-error-msg">
                      {joinInspection.directionConflictMessage}
                    </span>
                  </div>
                ) : null}

                {!joinInspection.relayMatchesCurrent ? (
                  <div role="status" className="profile-reconnect-box profile-reconnect-box-warn">
                    <div className="profile-reconnect-heading">
                      <ShieldAlert size={14} aria-hidden="true" />
                      <span>
                        {joinInspection.isKnownRelay
                          ? 'Different Relay Server Selected'
                          : 'Unknown Custom Relay Server'}
                      </span>
                    </div>
                    <span>
                      This invitation uses{' '}
                      <strong>
                        {formatRelayDisplay(
                          validJoinedInvite.relay,
                          snapshot.officialRelay,
                          snapshot.legacyRelay,
                          customRelays,
                        )}
                      </strong>
                      {snapshot.relay
                        ? ` instead of your current server (${formatRelayName(
                            snapshot.relay,
                            snapshot.officialRelay,
                            snapshot.legacyRelay,
                            customRelays,
                          )})`
                        : ''}
                      . WorkCody never switches servers silently or forwards another server’s
                      credentials.
                    </span>

                    {joinInspection.requiresStopBeforeSwitch ? (
                      <p className="warn-text">
                        Stop active STCP tunnels in Connections before switching relay servers.
                      </p>
                    ) : !joinInspection.isKnownRelay ? (
                      <label className="twoway-confirm">
                        <input
                          type="checkbox"
                          name="trustUnknownRelay"
                          checked={trustUnknownRelay}
                          onChange={(e) => setTrustUnknownRelay(e.target.checked)}
                        />
                        <span>
                          I trust custom relay server{' '}
                          <code className="meta-code">
                            {validJoinedInvite.relay.host}:{validJoinedInvite.relay.port}
                          </code>{' '}
                          and want to switch to it.
                        </span>
                      </label>
                    ) : (
                      <label className="twoway-confirm">
                        <input
                          type="checkbox"
                          name="confirmRelaySwitch"
                          checked={confirmRelaySwitch}
                          onChange={(e) => setConfirmRelaySwitch(e.target.checked)}
                        />
                        <span>Switch active relay server to match this invitation.</span>
                      </label>
                    )}
                  </div>
                ) : null}

                {joinInspection.isOfficialRelay &&
                joinTargetGuestState &&
                !joinTargetGuestState.canConnect ? (
                  <div className="profile-reconnect-box profile-reconnect-box-warn">
                    <div className="profile-reconnect-heading">
                      <span>{joinTargetGuestState.headline}</span>
                    </div>
                    <span>{joinTargetGuestState.detail}</span>
                    <div className="step-error-actions">
                      {joinTargetGuestState.canRefresh && (
                        <button type="button" className="btn btn-secondary btn-sm"
                          disabled={Boolean(joinGuestBusy) || joinInspection.requiresStopBeforeSwitch ||
                            (!joinInspection.relayMatchesCurrent && !confirmRelaySwitch)}
                          onClick={() => void handleJoinInlineGuest('refresh')}>
                          {strings.relay.refreshGuest}
                        </button>
                      )}
                      {joinTargetGuestState.canClaim ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={
                            Boolean(joinGuestBusy) || joinInspection.requiresStopBeforeSwitch || (!joinInspection.relayMatchesCurrent && !confirmRelaySwitch)
                          }
                          onClick={() => void handleJoinInlineGuest('claim')}
                        >
                          {joinGuestBusy === 'claim'
                            ? strings.relay.claimingGuest
                            : strings.relay.continueAsGuest}
                        </button>
                      ) : null}
                      {joinTargetGuestState.canRenew ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={Boolean(joinGuestBusy)}
                          onClick={() => void handleJoinInlineGuest('renew')}
                        >
                          <Clock size={12} aria-hidden="true" />
                          <span>
                            {joinGuestBusy === 'renew'
                              ? strings.relay.renewingGuest
                              : strings.relay.renewAccess}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {joinInspection.exposesLocalT3 ? (
                  <div
                    className={`service-status-banner ${
                      snapshot.serviceReady ? 'service-status-ok' : 'service-status-warn'
                    }`}
                  >
                    <div className="service-status-text">
                      <span
                        className={`status-dot ${
                          snapshot.serviceReady ? 'status-dot-ok' : 'status-dot-warn'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="selectable">
                        {snapshot.serviceReady
                          ? strings.newLink.receiveReadyText(snapshot.servicePort)
                          : strings.newLink.receiveNotReadyText}
                      </span>
                    </div>
                    <div className="service-status-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={onRefresh}
                        disabled={refreshing}
                      >
                        <RefreshCw
                          size={12}
                          className={refreshing ? 'spin' : ''}
                          aria-hidden="true"
                        />
                        <span>{strings.newLink.recheckButton}</span>
                      </button>
                      {!snapshot.serviceReady ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={onOpenT3}
                          disabled={openingT3}
                        >
                          <span>{strings.toolbar.openT3}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div className="field">
                  <label htmlFor={joinRemarkId} className="field-label">
                    {strings.newLink.displayNameLabel}
                  </label>
                  <input
                    id={joinRemarkId}
                    type="text"
                    name="joinDisplayName"
                    className="input"
                    maxLength={80}
                    value={joinRemark}
                    onChange={(e) => setJoinRemark(e.target.value)}
                    placeholder={strings.newLink.displayNamePlaceholder}
                    autoComplete="off"
                    disabled={joining}
                  />
                </div>

                {joinError && joinDiagnosis ? (
                  <div role="alert" className="step-error-card">
                    <span className="step-error-msg">{joinDiagnosis.message}</span>
                    <p className="step-error-hint">{joinDiagnosis.hint}</p>
                  </div>
                ) : null}

                <div className="form-actions">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={
                      joining ||
                      Boolean(joinInspection.directionConflictMessage) ||
                      joinInspection.requiresStopBeforeSwitch ||
                      !snapshot.frpcAvailable ||
                      joinInspection.needsLocalT3Start ||
                      (joinInspection.isOfficialRelay &&
                        Boolean(joinTargetGuestState && !joinTargetGuestState.canConnect)) ||
                      (!joinInspection.relayMatchesCurrent &&
                        (!joinInspection.isKnownRelay
                          ? !trustUnknownRelay
                          : !confirmRelaySwitch))
                    }
                  >
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span>
                      {joining
                        ? strings.newLink.joiningButton
                        : strings.newLink.joinConfirmButton}
                    </span>
                  </button>
                </div>
              </div>
            ) : null}
          </form>
        </section>
      ) : null}

      {session ? (
        <section className="panel" aria-label="Active Connection & T3 Pairing">
          <div className="panel-header">
            <div className="panel-heading-group">
              <div className="panel-title-row">
                <h3 className="panel-title">
                  {session.displayName} · {modeTitle(session.localMode)}
                </h3>
                <span className="direction-tag">
                  {formatRelayName(
                    session.relay,
                    snapshot.officialRelay,
                    snapshot.legacyRelay,
                    customRelays,
                  )}
                </span>
              </div>
              <p className="panel-subtitle">
                Group <code className="meta-code selectable">{session.groupId.slice(0, 8)}</code> ·{' '}
                {session.source === 'create'
                  ? 'Share your invitation privately, then complete T3 authorization below.'
                  : 'STCP tunnel configured. Complete T3 verification and pairing below.'}
              </p>
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={clearTransientSecrets}
            >
              Start Another
            </button>
          </div>

          {session.shortcutWarning && (
            <p role="alert" className="field-error">
              A shortcut could not be saved. Keep the invitation privately for reconnection.
            </p>
          )}
          {session.invitationToken ? (
            <div className="invitation-share-card">
              <div className="step-heading-row">
                <strong>Private Connection Invitation</strong>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleCopyCreatedInvitation()}
                >
                  {copiedInvite ? (
                    <>
                      <Check size={13} aria-hidden="true" />
                      <span>{strings.newLink.copiedInvitationButton}</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} aria-hidden="true" />
                      <span>{strings.newLink.copyInvitationButton}</span>
                    </>
                  )}
                </button>
              </div>
              <code className="meta-code invitation-preview-code selectable">
                {session.invitationToken}
              </code>
              <p className="field-hint">{strings.newLink.invitationPrivacyWarning}</p>
            </div>
          ) : null}

          {session.legs.some((l) => l.error) ? (
            <div className="subform-stack">
              {session.legs
                .filter((l) => l.error)
                .map((failedLeg) => (
                  <div key={failedLeg.name} role="alert" className="step-error-card">
                    <span className="step-error-msg">
                      {failedLeg.direction === 'send' ? 'Send Tasks' : 'Receive Tasks'} (
                      {failedLeg.name}): {failedLeg.error}
                    </span>
                    <div className="step-error-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={retryingLegName === failedLeg.name}
                        onClick={() => void handleRetrySessionLeg(failedLeg)}
                      >
                        <RefreshCw
                          size={12}
                          className={retryingLegName === failedLeg.name ? 'spin' : ''}
                          aria-hidden="true"
                        />
                        <span>
                          Retry {failedLeg.direction === 'send' ? 'Send' : 'Receive'} Tunnel
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          ) : null}

          {sessionSendLeg ? (
            <SendTunnelPairingCard
              tunnel={liveSendTunnel}
              tunnelName={sessionSendLeg.name}
              snapshot={snapshot}
              verification={sendVerification}
              onVerifyTunnel={onVerifyTunnel}
              onLink={onLink}
              onOpenT3={onOpenT3}
              openingT3={openingT3}
              onRequestUnlink={onRequestUnlink}
              onLinked={(peerLabel) => {
                setLinkedInSession(true)
                onNotice(`Linked to "${peerLabel}". Open T3 Code to delegate tasks.`)
              }}
            />
          ) : null}

          {sessionReceiveLeg ? (
            <ReceivePairingGuideCard
              tunnel={liveReceiveTunnel}
              tunnelName={sessionReceiveLeg.name}
              serviceReady={snapshot.serviceReady}
              servicePort={snapshot.servicePort}
              openingT3={openingT3}
              onOpenT3={onOpenT3}
            />
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
