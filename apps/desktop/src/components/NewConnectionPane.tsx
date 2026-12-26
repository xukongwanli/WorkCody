import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Square,
  Wand2,
} from 'lucide-react'
import type { Direction, LinkInput, Relay, Snapshot, Tunnel, TunnelInput } from '../bridge'
import { api } from '../bridge'
import { strings } from '../strings'
import {
  buildVisitorUrl,
  copyPlainText,
  extractErrorMessage,
  generateEphemeralSecret,
  validatePairingCode,
  validateT3Url,
  validateTunnelName,
  validateTunnelSecret,
} from '../utils'
import type { ProfileAction } from './Profiles'
import type { Preferences } from '../preferences'
import { RelaySection } from './RelaySection'
import {
  buildWizardSteps,
  classifyStepFailure,
  describeTunnelStatus,
  formatAccessScopeLabel,
  formatCredentialMissingNotice,
  getCredentialGuide,
  getRecommendedProfiles,
  isOfficialRelay,
  resolveRelayCredentialState,
  resolveSendLinkSkipState,
} from './connectionWizard'
import './new-connection.css'

export interface NewConnectionPreset {
  direction: Direction
  transport: 'direct' | 'stcp'
  prefillUrl?: string
}

export interface NewConnectionPaneProps {
  onProfile: (action: ProfileAction) => void
  defaults: Preferences
  snapshot: Snapshot
  preset: NewConnectionPreset | null
  refreshing: boolean
  openingT3: boolean
  onConsumePreset: () => void
  onSaveRelay: (relay: Relay) => Promise<void>
  onStartTunnel: (input: TunnelInput) => Promise<Snapshot>
  onRequestStopTunnel: (tunnel: Tunnel) => void
  onLink: (input: LinkInput) => Promise<void>
  onOpenT3: () => void
  onRefresh: () => void
  onNotice: (message: string) => void
  onLinkedSuccess: (message: string) => void
}

export function NewConnectionPane({
  defaults,
  onProfile,
  snapshot,
  preset,
  refreshing,
  openingT3,
  onConsumePreset,
  onSaveRelay,
  onStartTunnel,
  onRequestStopTunnel,
  onLink,
  onOpenT3,
  onRefresh,
  onNotice,
  onLinkedSuccess,
}: NewConnectionPaneProps) {
  const sendNameId = useId()
  const sendSecretId = useId()
  const targetUrlId = useId()
  const pairingCodeId = useId()
  const receiveNameId = useId()
  const receiveSecretId = useId()

  const sendNameInputRef = useRef<HTMLInputElement | null>(null)
  const sendSecretInputRef = useRef<HTMLInputElement | null>(null)
  const targetUrlInputRef = useRef<HTMLInputElement | null>(null)
  const pairingCodeInputRef = useRef<HTMLInputElement | null>(null)
  const receiveNameInputRef = useRef<HTMLInputElement | null>(null)
  const receiveSecretInputRef = useRef<HTMLInputElement | null>(null)

  const sendCardBtnRef = useRef<HTMLButtonElement | null>(null)
  const receiveCardBtnRef = useRef<HTMLButtonElement | null>(null)
  const supervisedBtnRef = useRef<HTMLButtonElement | null>(null)
  const readOnlyBtnRef = useRef<HTMLButtonElement | null>(null)

  const [direction, setDirection] = useState<Direction>(defaults.direction)
  const [sendTransport, setSendTransport] = useState<'direct' | 'stcp'>(defaults.transport)
  const [receivePath, setReceivePath] = useState<'direct' | 'stcp'>(defaults.transport)

  // Two-way collaboration mode & separate directional permission confirmations
  const [twoWayMode, setTwoWayMode] = useState(false)
  const [outboundDoneInSession, setOutboundDoneInSession] = useState(false)
  const [inboundScopeConfirmed, setInboundScopeConfirmed] = useState(false)

  // Allows manually opening the pairing form even when an active STCP link already exists
  const [manualPairOverride, setManualPairOverride] = useState(false)

  // Send STCP visitor state (secret held in transient React state only)
  const [sendTunnelName, setSendTunnelName] = useState('')
  const [sendTunnelSecret, setSendTunnelSecret] = useState('')
  const [showSendSecret, setShowSendSecret] = useState(false)
  const [startingSendTunnel, setStartingSendTunnel] = useState(false)
  const [sendTunnelError, setSendTunnelError] = useState<string | null>(null)

  // Outbound T3 link state (pairing code held in transient React state only)
  const [targetUrl, setTargetUrl] = useState('')
  const [pairingCode, setPairingCode] = useState('')
  const [showPairingCode, setShowPairingCode] = useState(false)
  const [access, setAccess] = useState<LinkInput['access']>('approval-required')
  const [linking, setLinking] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)

  // Receive STCP host state (secret held in transient React state only)
  const [receiveTunnelName, setReceiveTunnelName] = useState('')
  const [receiveTunnelSecret, setReceiveTunnelSecret] = useState('')
  const [showReceiveSecret, setShowReceiveSecret] = useState(false)
  const [copiedReceiveSecret, setCopiedReceiveSecret] = useState(false)
  const [startingReceiveTunnel, setStartingReceiveTunnel] = useState(false)
  const [receiveTunnelError, setReceiveTunnelError] = useState<string | null>(null)
  const [copiedCli, setCopiedCli] = useState(false)

  // Apply external navigation presets (e.g., clicking "Pair with T3 ->" on a visitor tunnel)
  useEffect(() => {
    if (!preset) {
      return
    }
    setDirection(preset.direction)
    setManualPairOverride(false)
    if (preset.direction === 'send') {
      setSendTransport(preset.transport)
      if (preset.prefillUrl) {
        setTargetUrl(preset.prefillUrl)
        window.setTimeout(() => {
          pairingCodeInputRef.current?.focus()
        }, 20)
      }
    } else {
      setReceivePath(preset.transport)
    }
    onConsumePreset()
  }, [preset, onConsumePreset])

  const clearAllSecrets = () => {
    setSendTunnelSecret('')
    setShowSendSecret(false)
    setPairingCode('')
    setShowPairingCode(false)
    setReceiveTunnelSecret('')
    setShowReceiveSecret(false)
    setCopiedReceiveSecret(false)
  }

  // Never carry a typed secret or old visitor address to a newly selected relay.
  const selectedRelay = snapshot.relay?.host + ':' + snapshot.relay?.port
  const previousRelay = useRef(selectedRelay)
  useEffect(() => {
    if (previousRelay.current === selectedRelay) return
    previousRelay.current = selectedRelay
    clearAllSecrets()
    setManualPairOverride(false)
    setTargetUrl('')
  }, [selectedRelay])

  const handleSelectDirection = (next: Direction) => {
    if (next === direction) {
      return
    }
    clearAllSecrets()
    setManualPairOverride(false)
    setSendTunnelError(null)
    setLinkError(null)
    setReceiveTunnelError(null)
    setDirection(next)
  }

  const handleSelectSendTransport = (next: 'direct' | 'stcp') => {
    if (next === sendTransport) {
      return
    }
    setSendTunnelSecret('')
    setShowSendSecret(false)
    setSendTunnelError(null)
    setLinkError(null)
    setManualPairOverride(false)
    setTargetUrl('')
    setPairingCode('')
    setSendTransport(next)
  }

  const handleSelectReceivePath = (next: 'direct' | 'stcp') => {
    if (next === receivePath) {
      return
    }
    setReceiveTunnelSecret('')
    setShowReceiveSecret(false)
    setCopiedReceiveSecret(false)
    setReceiveTunnelError(null)
    setReceivePath(next)
  }

  const allSendTunnels = snapshot.tunnels.filter((t) => t.direction === 'send')
  const runningSendTunnels = allSendTunnels.filter((t) => t.status === 'running')
  const nonRunningSendTunnels = allSendTunnels.filter((t) => t.status !== 'running')
  const receiveTunnels = snapshot.tunnels.filter((t) => t.direction === 'receive')

  const activeTransport = direction === 'send' ? sendTransport : receivePath
  const credentialState = resolveRelayCredentialState(snapshot, snapshot.relay)
  const credentialItems = getCredentialGuide(
    snapshot.platform,
    credentialState,
    snapshot.relay !== null,
  )
  const recommendedProfiles = getRecommendedProfiles(snapshot, direction)

  const [match, setMatch] = useState<{ url: string; id: string | null } | null>(null)
  useEffect(() => {
    if (direction !== 'send' || !snapshot.links.length) return
    const candidate = validateT3Url(targetUrl)
    if (!candidate.ok) return
    let current = true
    void api
      .linkForUrl(candidate.normalized)
      .then((id) => {
        if (current) setMatch({ url: targetUrl, id })
      })
      .catch(() => {
        if (current) setMatch(null)
      })
    return () => {
      current = false
    }
  }, [targetUrl, direction, snapshot.links])

  const sendLinkResolution = resolveSendLinkSkipState({
    matchedId: match?.url === targetUrl ? match.id : null,
    snapshot,
    transport: sendTransport,
    tunnelName: sendTunnelName,
    targetUrl,
  })
  const skippingSendPairing =
    direction === 'send' && sendLinkResolution.kind === 'skip-pairing' && !manualPairOverride

  useEffect(() => {
    if (skippingSendPairing) {
      setPairingCode('')
      setShowPairingCode(false)
    }
  }, [skippingSendPairing])

  const wizardSteps = buildWizardSteps({
    direction,
    transport: activeTransport,
    twoWayMode,
    serviceReady: snapshot.serviceReady,
    sendTunnels: allSendTunnels,
    receiveTunnels,
    targetUrl,
    sendTunnelError,
    receiveTunnelError,
    linkError,
    sendLinkResolution,
    manualPairOverride,
  })

  const handleStartSendTunnel = async (event: FormEvent) => {
    event.preventDefault()
    setSendTunnelError(null)

    if (!snapshot.relay) {
      setSendTunnelError(strings.validation.relayRequired)
      return
    }

    const nameCheck = validateTunnelName(sendTunnelName)
    if (!nameCheck.ok) {
      setSendTunnelError(
        nameCheck.reason === 'empty'
          ? strings.validation.tunnelNameRequired
          : strings.validation.tunnelNameInvalid,
      )
      sendNameInputRef.current?.focus()
      return
    }

    const secretCheck = validateTunnelSecret(sendTunnelSecret)
    if (!secretCheck.ok) {
      setSendTunnelError(
        secretCheck.reason === 'empty'
          ? strings.validation.tunnelSecretRequired
          : strings.validation.tunnelSecretInvalid,
      )
      sendSecretInputRef.current?.focus()
      return
    }
    const secretValue = secretCheck.secret

    setSendTunnelSecret('')
    setShowSendSecret(false)
    setStartingSendTunnel(true)
    try {
      const updated = await onStartTunnel({
        direction: 'send',
        name: nameCheck.name,
        secret: secretValue,
        expectedRelay: snapshot.relay,
      })

      const matched = updated.tunnels.find(
        (t) => t.direction === 'send' && t.name === nameCheck.name && t.status === 'running',
      )
      if (!matched) {
        const failedMatch = updated.tunnels.find(
          (t) => t.direction === 'send' && t.name === nameCheck.name,
        )
        const specificError =
          failedMatch && typeof failedMatch.error === 'string' && failedMatch.error.trim()
            ? failedMatch.error.trim()
            : strings.errors.startTunnelFailed
        throw new Error(specificError)
      }

      setSendTunnelName('')
      setManualPairOverride(false)
      const visitorUrl = buildVisitorUrl(matched.localPort)
      setTargetUrl(visitorUrl)

      const existingValidLink = updated.links.find(
        (l) => l.method === 'stcp' && l.tunnelName === nameCheck.name && !l.expired,
      )
      if (existingValidLink) {
        onNotice(
          `Visitor tunnel "${nameCheck.name}" is running at ${visitorUrl}. Existing T3 link "${existingValidLink.name}" is active—pairing skipped.`,
        )
      } else {
        onNotice(strings.newLink.sendTunnelStartedNotice(nameCheck.name, visitorUrl))
        window.setTimeout(() => {
          pairingCodeInputRef.current?.focus()
        }, 20)
      }
    } catch (err) {
      setSendTunnelError(extractErrorMessage(err, strings.errors.startTunnelFailed, [secretValue]))
    } finally {
      setStartingSendTunnel(false)
    }
  }

  const handleSubmitLink = async (event: FormEvent) => {
    event.preventDefault()
    setLinkError(null)

    const urlCheck = validateT3Url(targetUrl)
    if (!urlCheck.ok) {
      if (urlCheck.reason === 'empty') {
        setLinkError(strings.validation.urlRequired)
      } else if (urlCheck.reason === 'invalidSyntax') {
        setLinkError(strings.validation.urlInvalidSyntax)
      } else if (urlCheck.reason === 'hasPathOrToken') {
        setLinkError(strings.validation.urlHasPathOrToken)
      } else {
        setLinkError(strings.validation.urlUnsupportedProtocol)
      }
      targetUrlInputRef.current?.focus()
      return
    }

    const codeCheck = validatePairingCode(pairingCode)
    if (!codeCheck.ok) {
      setLinkError(
        codeCheck.reason === 'empty'
          ? strings.validation.pairingCodeRequired
          : strings.validation.pairingCodeInvalid,
      )
      pairingCodeInputRef.current?.focus()
      return
    }
    const codeValue = codeCheck.code

    setPairingCode('')
    setShowPairingCode(false)
    setLinking(true)
    try {
      await onLink({
        url: urlCheck.normalized,
        code: codeValue,
        access,
      })
      setTargetUrl('')
      setManualPairOverride(false)
      setOutboundDoneInSession(true)

      if (twoWayMode) {
        handleSelectDirection('receive')
        onNotice(
          'Outbound T3 link saved. Now review and confirm separate inbound permissions (Teammate → This device) below.',
        )
      } else {
        onLinkedSuccess(strings.newLink.linkSuccessNotice)
      }
    } catch (err) {
      setLinkError(extractErrorMessage(err, strings.errors.linkFailed, [codeValue]))
    } finally {
      setLinking(false)
    }
  }

  const handleGenerateReceiveSecret = () => {
    const generated = generateEphemeralSecret(24)
    setReceiveTunnelSecret(generated)
    setShowReceiveSecret(true)
    setCopiedReceiveSecret(false)
    setReceiveTunnelError(null)
  }

  const handleCopyReceiveSecret = async () => {
    const value = receiveTunnelSecret.trim()
    if (!value) {
      return
    }
    const ok = await copyPlainText(value)
    if (ok) {
      setCopiedReceiveSecret(true)
      window.setTimeout(() => setCopiedReceiveSecret(false), 1600)
    }
  }

  const handleStartReceiveTunnel = async (event: FormEvent) => {
    event.preventDefault()
    setReceiveTunnelError(null)

    if (!snapshot.serviceReady || snapshot.servicePort === null) {
      setReceiveTunnelError(strings.validation.t3ServiceRequiredForReceive)
      return
    }

    if (!snapshot.relay) {
      setReceiveTunnelError(strings.validation.relayRequired)
      return
    }

    const nameCheck = validateTunnelName(receiveTunnelName)
    if (!nameCheck.ok) {
      setReceiveTunnelError(
        nameCheck.reason === 'empty'
          ? strings.validation.tunnelNameRequired
          : strings.validation.tunnelNameInvalid,
      )
      receiveNameInputRef.current?.focus()
      return
    }

    const secretCheck = validateTunnelSecret(receiveTunnelSecret)
    if (!secretCheck.ok) {
      setReceiveTunnelError(
        secretCheck.reason === 'empty'
          ? strings.validation.tunnelSecretRequired
          : strings.validation.tunnelSecretInvalid,
      )
      receiveSecretInputRef.current?.focus()
      return
    }
    const secretValue = secretCheck.secret

    setReceiveTunnelSecret('')
    setShowReceiveSecret(false)
    setCopiedReceiveSecret(false)
    setStartingReceiveTunnel(true)
    try {
      await onStartTunnel({
        direction: 'receive',
        name: nameCheck.name,
        secret: secretValue,
        expectedRelay: snapshot.relay,
        servicePort: snapshot.servicePort,
      })
      setReceiveTunnelName('')
      onNotice(strings.newLink.receiveTunnelStartedNotice(nameCheck.name))
    } catch (err) {
      setReceiveTunnelError(
        extractErrorMessage(err, strings.errors.startTunnelFailed, [secretValue]),
      )
    } finally {
      setStartingReceiveTunnel(false)
    }
  }

  const handleCopyPairCli = async () => {
    const ok = await copyPlainText(strings.newLink.cliPairCommand)
    if (ok) {
      setCopiedCli(true)
      window.setTimeout(() => setCopiedCli(false), 1600)
    }
  }

  const handlePrepareTunnelRetry = (tunnel: Tunnel) => {
    if (tunnel.status !== 'failed') {
      onRequestStopTunnel(tunnel)
      return
    }
    if (snapshot.relay) {
      onProfile({
        mode: 'reconnect',
        profile: { ...tunnel, label: tunnel.name, relay: snapshot.relay },
      })
    }
  }

  const handleUseVisitorForPairing = (visitorUrl: string) => {
    setSendTransport('stcp')
    setSendTunnelName('')
    setManualPairOverride(false)
    setTargetUrl(visitorUrl)
    setLinkError(null)
    window.setTimeout(() => {
      pairingCodeInputRef.current?.focus()
    }, 20)
  }

  const sendTunnelDiagnosis = sendTunnelError
    ? classifyStepFailure('tunnel', sendTunnelError, snapshot.platform)
    : null
  const receiveTunnelDiagnosis = receiveTunnelError
    ? classifyStepFailure('tunnel', receiveTunnelError, snapshot.platform)
    : null
  const linkDiagnosis = linkError
    ? classifyStepFailure('pairing', linkError, snapshot.platform)
    : null

  const relayOfficial = isOfficialRelay(snapshot.relay, snapshot.officialRelay)
  const showRelayCredentialWarning =
    relayOfficial && snapshot.platform === 'macos' && credentialState === 'missing'

  return (
    <div className="pane-stack">
      <section className="panel">
        <div className="wizard-header-row">
          <div className="panel-header-simple">
            <h2 className="panel-title">{strings.newLink.heading}</h2>
            <p className="panel-subtitle">
              Choose a direction and connection method. Review permissions before pairing.
            </p>
          </div>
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

        <div
          role="radiogroup"
          aria-label={strings.newLink.directionGroupLabel}
          className="direction-grid"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
              e.preventDefault()
              handleSelectDirection('receive')
              receiveCardBtnRef.current?.focus()
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
              e.preventDefault()
              handleSelectDirection('send')
              sendCardBtnRef.current?.focus()
            }
          }}
        >
          <button
            ref={sendCardBtnRef}
            type="button"
            role="radio"
            aria-checked={direction === 'send'}
            tabIndex={direction === 'send' ? 0 : -1}
            className={`choice-card ${direction === 'send' ? 'choice-card-active' : ''}`}
            onClick={() => handleSelectDirection('send')}
          >
            <div className="choice-card-top">
              <span className="choice-icon" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
              <span className="direction-tag">{strings.newLink.sendCardBadge}</span>
            </div>
            <span className="choice-title">{strings.newLink.sendCardTitle}</span>
            <span className="choice-body">{strings.newLink.sendCardBody}</span>
          </button>

          <button
            ref={receiveCardBtnRef}
            type="button"
            role="radio"
            aria-checked={direction === 'receive'}
            tabIndex={direction === 'receive' ? 0 : -1}
            className={`choice-card ${direction === 'receive' ? 'choice-card-active' : ''}`}
            onClick={() => handleSelectDirection('receive')}
          >
            <div className="choice-card-top">
              <span className="choice-icon" aria-hidden="true">
                <ArrowDownLeft size={15} />
              </span>
              <span className="direction-tag">{strings.newLink.receiveCardBadge}</span>
            </div>
            <span className="choice-title">{strings.newLink.receiveCardTitle}</span>
            <span className="choice-body">{strings.newLink.receiveCardBody}</span>
          </button>
        </div>

        <div className="one-way-callout one-way-callout-bar">
          <div className="one-way-callout-main">
            <ShieldCheck size={15} aria-hidden="true" className="callout-icon" />
            <span>{strings.newLink.oneWayNotice}</span>
          </div>
          <button
            type="button"
            className="btn-link"
            aria-expanded={twoWayMode}
            onClick={() => setTwoWayMode((current) => !current)}
          >
            {twoWayMode ? 'Hide two-way checklist' : 'Two-way setup (A ↔ B)…'}
          </button>
        </div>

        {twoWayMode ? (
          <div className="twoway-card" role="region" aria-label="Two-way permission checklist">
            <p className="twoway-intro">
              Two-way collaboration requires two separate T3 links. Each side chooses, approves, and
              can revoke access independently.
            </p>
            <div className="twoway-legs">
              <div className={`twoway-leg ${direction === 'send' ? 'twoway-leg-active' : ''}`}>
                <div className="twoway-leg-top">
                  <span className="twoway-leg-title">1. Outbound (This device → Teammate)</span>
                  <span className={`pill ${outboundDoneInSession ? 'pill-ok' : 'pill-accent'}`}>
                    {outboundDoneInSession
                      ? 'Linked'
                      : direction === 'send'
                        ? 'Current leg'
                        : 'Pending'}
                  </span>
                </div>
                <p className="twoway-leg-body">
                  Request <strong>Supervised</strong> (recommended) or <strong>Read-only</strong>{' '}
                  when pairing. Your teammate approves actions on their machine.
                </p>
                {direction !== 'send' ? (
                  <div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleSelectDirection('send')}
                    >
                      Switch to Outbound
                    </button>
                  </div>
                ) : null}
              </div>

              <div className={`twoway-leg ${direction === 'receive' ? 'twoway-leg-active' : ''}`}>
                <div className="twoway-leg-top">
                  <span className="twoway-leg-title">2. Inbound (Teammate → This device)</span>
                  <span className={`pill ${inboundScopeConfirmed ? 'pill-ok' : 'pill-neutral'}`}>
                    {inboundScopeConfirmed
                      ? 'Scope confirmed'
                      : direction === 'receive'
                        ? 'Current leg'
                        : 'Separate grant'}
                  </span>
                </div>
                <p className="twoway-leg-body">
                  Granted separately on <strong>this</strong> device in T3 Code (use a distinct STCP
                  tunnel name if both directions use STCP).
                </p>
                <label className="twoway-confirm">
                  <input
                    type="checkbox"
                    checked={inboundScopeConfirmed}
                    onChange={(e) => setInboundScopeConfirmed(e.target.checked)}
                  />
                  <span>I reviewed inbound permissions separately in T3 Code.</span>
                </label>
                {direction !== 'receive' ? (
                  <div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleSelectDirection('receive')}
                    >
                      Switch to Inbound
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        <details className="credential-disclosure">
          <summary className="credential-summary">
            <span className="credential-summary-main">
              <KeyRound size={13} aria-hidden="true" className="callout-icon" />
              <span>Relay access, tunnel secret and pairing code</span>
            </span>
            <span className="credential-summary-hint">What each one does</span>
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

      {recommendedProfiles.length > 0 ? (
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
              <span className="count-badge">{recommendedProfiles.length}</span>
            </div>
            <p className="panel-subtitle">
              {direction === 'send'
                ? 'Reconnect an existing visitor tunnel on its saved 127.0.0.1 port. Active T3 links skip re-pairing automatically.'
                : 'Reconnect an existing receive tunnel. Teammates already linked to this device do not need a new pairing code.'}
            </p>
          </div>

          <ul className="entity-list" role="list">
            {recommendedProfiles.map((item) => {
              const liveTunnel = item.activeTunnel

              return (
                <li key={item.profile.id} className="entity-row reconnect-shortcut-row">
                  <div className="entity-main">
                    <div className="entity-title-line">
                      <strong className="entity-name">{item.profile.label}</strong>
                      {item.tunnelSummary ? (
                        <span className={`pill ${item.tunnelSummary.pillClass}`}>
                          {item.tunnelSummary.label}
                        </span>
                      ) : (
                        <span className="pill pill-neutral">Tunnel stopped</span>
                      )}
                      {item.linkState === 'valid' && item.linkedEnv ? (
                        <span
                          className="pill pill-ok wizard-truncate-pill"
                          title={`Linked to ${item.linkedEnv.name} — skip pairing`}
                        >
                          T3 Linked · {item.linkedEnv.name}
                        </span>
                      ) : null}
                      {item.linkState === 'expired' ? (
                        <span className="pill pill-warn">Link expired</span>
                      ) : null}
                    </div>
                    <span className="field-hint">
                      {item.profile.name} · {item.relayDisplay}
                      {item.visitorUrl ? ` · ${item.visitorUrl}` : ''}
                    </span>
                    <p
                      className={`profile-guidance ${
                        item.tunnelSummary?.isFailed || item.hasDirectionConflict
                          ? 'profile-guidance-err'
                          : ''
                      }`}
                    >
                      {item.guidance}
                    </p>
                  </div>

                  <div className="reconnect-shortcut-actions">
                    {!liveTunnel || (item.tunnelSummary?.isFailed && !item.hasDirectionConflict) ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          if (direction === 'send') {
                            setSendTransport('stcp')
                          } else {
                            setReceivePath('stcp')
                          }
                          onProfile({ mode: 'reconnect', profile: item.profile })
                        }}
                      >
                        <Plug size={13} aria-hidden="true" />
                        <span>{liveTunnel ? 'Retry Reconnect…' : 'Reconnect…'}</span>
                      </button>
                    ) : item.tunnelSummary?.isFailed ? (
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() => handlePrepareTunnelRetry(liveTunnel)}
                      >
                        <Square size={11} aria-hidden="true" />
                        <span>Retry…</span>
                      </button>
                    ) : item.tunnelSummary?.isReconnecting ? (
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
                    ) : item.tunnelSummary?.isRunning && direction === 'send' ? (
                      item.linkState === 'valid' ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={onOpenT3}
                          disabled={openingT3}
                        >
                          <span>{strings.toolbar.openT3}</span>
                          <ExternalLink size={12} aria-hidden="true" />
                        </button>
                      ) : item.visitorUrl ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleUseVisitorForPairing(item.visitorUrl!)}
                        >
                          <span>{strings.tunnels.useForLink}</span>
                          <ArrowRight size={12} aria-hidden="true" />
                        </button>
                      ) : null
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {direction === 'send' ? (
        <section className="panel">
          <div className="transport-bar">
            <span className="field-label">2. {strings.newLink.transportLabel}</span>
            <div className="segmented" role="group" aria-label={strings.newLink.transportLabel}>
              <button
                type="button"
                className={`segmented-btn ${sendTransport === 'direct' ? 'segmented-btn-active' : ''}`}
                aria-pressed={sendTransport === 'direct'}
                onClick={() => handleSelectSendTransport('direct')}
              >
                {strings.newLink.transportDirect}
              </button>
              <button
                type="button"
                className={`segmented-btn ${sendTransport === 'stcp' ? 'segmented-btn-active' : ''}`}
                aria-pressed={sendTransport === 'stcp'}
                onClick={() => handleSelectSendTransport('stcp')}
              >
                {strings.newLink.transportStcp}
              </button>
            </div>
          </div>

          <p className="transport-hint">
            {sendTransport === 'direct'
              ? strings.newLink.transportDirectHint
              : strings.newLink.transportStcpHint}
          </p>

          {sendTransport === 'stcp' ? (
            <div className="step-block step-block-divider">
              <div className="step-heading-row">
                <h3 className="step-title">3. Start Local STCP Visitor Tunnel</h3>
                <span className="direction-tag">Credentials 1 & 2 · Relay + STCP Secret</span>
              </div>
              <p className="step-desc">{strings.newLink.stcpSendStepBody}</p>

              {!snapshot.frpcAvailable ? (
                <div role="alert" className="inline-alert inline-alert-warn">
                  <span>{strings.newLink.frpcMissingWarning}</span>
                </div>
              ) : null}

              <RelaySection
                variant="flow"
                snapshot={snapshot}
                onSaveRelay={onSaveRelay}
                onSaved={onNotice}
              />

              {showRelayCredentialWarning ? (
                <div role="status" className="inline-alert inline-alert-warn">
                  <span>{formatCredentialMissingNotice(snapshot.platform, relayOfficial)}</span>
                </div>
              ) : null}

              {runningSendTunnels.length > 0 ? (
                <div className="chip-bar">
                  <span className="chip-bar-label">{strings.newLink.existingSendTunnelsLabel}</span>
                  <div className="chip-list">
                    {runningSendTunnels.map((tunnel) => {
                      const url = buildVisitorUrl(tunnel.localPort)
                      const hasValidLink = snapshot.links.some(
                        (l) => l.method === 'stcp' && l.tunnelName === tunnel.name && !l.expired,
                      )
                      return (
                        <button
                          key={tunnel.id}
                          type="button"
                          className={`chip ${targetUrl === url ? 'chip-active' : ''}`}
                          onClick={() => {
                            setSendTunnelName('')
                            setManualPairOverride(false)
                            setTargetUrl(url)
                            if (!hasValidLink) {
                              window.setTimeout(() => {
                                pairingCodeInputRef.current?.focus()
                              }, 20)
                            }
                          }}
                        >
                          {strings.newLink.useExistingVisitor(tunnel.name, url)}
                          {hasValidLink ? ' · Linked' : ''}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              {nonRunningSendTunnels.length > 0 ? (
                <div className="mini-tunnel-block">
                  <span className="field-label">Visitor tunnels needing attention</span>
                  <ul className="entity-list" role="list">
                    {nonRunningSendTunnels.map((tunnel) => {
                      const summary = describeTunnelStatus(tunnel)
                      return (
                        <li key={tunnel.id} className="entity-row entity-row-compact">
                          <div className="entity-main">
                            <div className="entity-title-line">
                              <span className="entity-name mono selectable">{tunnel.name}</span>
                              <span className={`pill ${summary.pillClass}`}>{summary.label}</span>
                              <span className="meta-caption mono">
                                {buildVisitorUrl(tunnel.localPort)}
                              </span>
                            </div>
                            <p
                              className={`profile-guidance ${
                                summary.isFailed ? 'profile-guidance-err' : ''
                              }`}
                            >
                              {summary.detail}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            onClick={() => handlePrepareTunnelRetry(tunnel)}
                          >
                            <Square size={11} aria-hidden="true" />
                            <span>{summary.isFailed ? 'Retry…' : strings.tunnels.stopButton}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null}

              <form className="subform" onSubmit={handleStartSendTunnel}>
                <div className="two-col-fields">
                  <div className="field">
                    <label htmlFor={sendNameId} className="field-label">
                      {strings.newLink.tunnelNameLabel}
                    </label>
                    <input
                      ref={sendNameInputRef}
                      id={sendNameId}
                      type="text"
                      className="input mono"
                      value={sendTunnelName}
                      onChange={(e) => {
                        setSendTunnelName(e.target.value)
                        setManualPairOverride(false)
                      }}
                      placeholder={strings.newLink.tunnelNameSendPlaceholder}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      disabled={startingSendTunnel || !snapshot.frpcAvailable}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor={sendSecretId} className="field-label">
                      {strings.newLink.tunnelSecretLabel}
                    </label>
                    <div className="secret-input-wrap">
                      <input
                        ref={sendSecretInputRef}
                        id={sendSecretId}
                        type={showSendSecret ? 'text' : 'password'}
                        className="input mono input-with-Reveal"
                        value={sendTunnelSecret}
                        onChange={(e) => setSendTunnelSecret(e.target.value)}
                        placeholder={strings.newLink.tunnelSecretPlaceholder}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        disabled={startingSendTunnel || !snapshot.frpcAvailable}
                      />
                      <button
                        type="button"
                        className="secret-toggle"
                        onClick={() => setShowSendSecret((v) => !v)}
                        aria-label={
                          showSendSecret ? strings.newLink.hideSecret : strings.newLink.showSecret
                        }
                        disabled={startingSendTunnel || !snapshot.frpcAvailable}
                      >
                        {showSendSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                </div>

                <p className="field-hint">
                  Shared only with your teammate for this tunnel (never paste your personal relay
                  credential or T3 pairing code). {strings.newLink.secretMemoryNote}
                </p>

                {sendTunnelError && sendTunnelDiagnosis ? (
                  <div role="alert" className="step-error-card">
                    <div className="step-error-top">
                      <span className="step-error-msg">{sendTunnelDiagnosis.message}</span>
                    </div>
                    <p className="step-error-hint">{sendTunnelDiagnosis.hint}</p>
                    <div className="step-error-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (!sendTunnelName.trim()) {
                            sendNameInputRef.current?.focus()
                          } else {
                            sendSecretInputRef.current?.focus()
                          }
                        }}
                      >
                        <span>{sendTunnelDiagnosis.retryLabel}</span>
                      </button>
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
                    </div>
                  </div>
                ) : null}

                <div className="form-actions">
                  <button
                    type="button"
                    className="btn btn-ghost save-profile"
                    disabled={!snapshot.relay}
                    onClick={() =>
                      onProfile({
                        mode: 'save',
                        profile: { name: sendTunnelName, direction: 'send' },
                      })
                    }
                  >
                    Save Connection
                  </button>
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={startingSendTunnel || !snapshot.frpcAvailable}
                  >
                    {startingSendTunnel
                      ? strings.newLink.startingTunnelButton
                      : sendTunnelError
                        ? 'Retry Visitor Tunnel'
                        : strings.newLink.startSendTunnelButton}
                  </button>
                </div>
              </form>
            </div>
          ) : null}

          <div className="step-block step-block-divider">
            <div className="field">
              <label htmlFor={targetUrlId} className="field-label">
                {strings.newLink.targetUrlLabel}
              </label>
              <input
                ref={targetUrlInputRef}
                id={targetUrlId}
                type="text"
                className="input mono"
                name="targetUrl"
                value={targetUrl}
                onChange={(e) => {
                  setTargetUrl(e.target.value)
                  setPairingCode('')
                  setShowPairingCode(false)
                  setManualPairOverride(false)
                }}
                placeholder={strings.newLink.targetUrlPlaceholder}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={linking}
              />
              {sendTransport === 'direct' && runningSendTunnels.length > 0 ? (
                <div className="chip-bar chip-bar-tight">
                  <span className="chip-bar-label">{strings.newLink.quickPickTunnelLabel}</span>
                  <div className="chip-list">
                    {runningSendTunnels.map((tunnel) => {
                      const url = buildVisitorUrl(tunnel.localPort)
                      return (
                        <button
                          key={tunnel.id}
                          type="button"
                          className={`chip ${targetUrl === url ? 'chip-active' : ''}`}
                          onClick={() => {
                            setManualPairOverride(false)
                            setTargetUrl(url)
                            pairingCodeInputRef.current?.focus()
                          }}
                        >
                          {tunnel.name} · {url}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </div>
            {skippingSendPairing && sendLinkResolution.kind === 'skip-pairing' ? (
              <div className="skip-pairing-card" role="status">
                <div className="skip-pairing-head">
                  <div className="skip-pairing-title-row">
                    <CheckCircle2 size={16} aria-hidden="true" />
                    <h3 className="skip-pairing-title">
                      {sendTransport === 'stcp' ? '4.' : '3.'} Use Existing T3 Link
                    </h3>
                    <span
                      className="pill pill-ok wizard-truncate-pill"
                      title={`Linked · ${sendLinkResolution.link.name}`}
                    >
                      Linked · {sendLinkResolution.link.name}
                    </span>
                    <span className="pill pill-neutral">
                      {formatAccessScopeLabel(sendLinkResolution.link.access)}
                    </span>
                  </div>
                </div>

                <p className="skip-pairing-body">
                  {!sendLinkResolution.tunnelName
                    ? 'T3 Code has a saved link for this address. Check its reachability before delegating.'
                    : sendLinkResolution.tunnelStatus === 'running'
                      ? `Visitor tunnel "${sendLinkResolution.tunnelName}" is running${
                          sendLinkResolution.visitorUrl
                            ? ` at ${sendLinkResolution.visitorUrl}`
                            : ''
                        }. T3 Code already holds a valid outbound link for this port—no new one-time pairing code is needed.`
                      : sendLinkResolution.tunnelStatus === 'reconnecting'
                        ? `T3 Code already holds a valid link to "${sendLinkResolution.link.name}". Wait for tunnel "${sendLinkResolution.tunnelName}" to finish reconnecting—no re-pairing needed.`
                        : `T3 Code already holds a valid link to "${sendLinkResolution.link.name}" for tunnel "${sendLinkResolution.tunnelName}". Start or reconnect the visitor tunnel above to restore reachability without re-pairing.`}
                </p>

                <div className="skip-pairing-actions">
                  <div className="skip-pairing-btn-group">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={onOpenT3}
                      disabled={openingT3}
                    >
                      <span>{strings.toolbar.openT3}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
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
                  </div>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => setManualPairOverride(true)}
                  >
                    Enter a new pairing code anyway…
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="step-heading-row">
                  <h3 className="step-title">
                    {sendTransport === 'stcp'
                      ? '4. Confirm Scope & Complete T3 Pairing'
                      : '3. Confirm Scope & Complete T3 Pairing'}
                  </h3>
                  <span className="direction-tag">One-time T3 code</span>
                </div>

                {manualPairOverride && sendLinkResolution.kind === 'skip-pairing' ? (
                  <div className="existing-links-hint-bar">
                    <span>
                      T3 Code already has a link to <strong>{sendLinkResolution.link.name}</strong>.
                    </span>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => setManualPairOverride(false)}
                    >
                      Skip pairing & use existing link
                    </button>
                  </div>
                ) : null}

                {sendLinkResolution.kind === 'expired-link' ? (
                  <div role="status" className="inline-alert inline-alert-warn">
                    <span>
                      Previous T3 session for <strong>{sendLinkResolution.link.name}</strong>{' '}
                      expired. Unlink the expired entry in Connections first, then paste a fresh
                      one-time pairing code below.
                    </span>
                  </div>
                ) : sendTransport === 'direct' &&
                  sendLinkResolution.kind === 'pair-needed' &&
                  sendLinkResolution.activeValidLinks.length > 0 &&
                  !targetUrl.trim() ? (
                  <div className="existing-links-hint-bar">
                    <span>
                      Already linked to your teammate? Valid T3 links do not need re-pairing—skip
                      this form and open T3 Code, or continue below to pair a new machine.
                    </span>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={onOpenT3}
                      disabled={openingT3}
                    >
                      <span>{strings.toolbar.openT3}</span>
                      <ExternalLink size={11} aria-hidden="true" />
                    </button>
                  </div>
                ) : null}

                <form className="subform" onSubmit={handleSubmitLink}>
                  <div className="field">
                    <span className="field-label">{strings.newLink.accessLabel}</span>
                    <div
                      role="radiogroup"
                      aria-label={strings.newLink.accessLabel}
                      className="access-grid"
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                          e.preventDefault()
                          setAccess('read-only')
                          readOnlyBtnRef.current?.focus()
                        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                          e.preventDefault()
                          setAccess('approval-required')
                          supervisedBtnRef.current?.focus()
                        }
                      }}
                    >
                      <button
                        ref={supervisedBtnRef}
                        type="button"
                        role="radio"
                        aria-checked={access === 'approval-required'}
                        tabIndex={access === 'approval-required' ? 0 : -1}
                        className={`access-card ${
                          access === 'approval-required' ? 'access-card-active' : ''
                        }`}
                        onClick={() => setAccess('approval-required')}
                        disabled={linking}
                      >
                        <div className="access-card-top">
                          <span className="access-title">
                            {strings.newLink.accessSupervisedTitle}
                          </span>
                          <span className="pill pill-accent">
                            {strings.newLink.accessSupervisedBadge}
                          </span>
                        </div>
                        <span className="access-body">{strings.newLink.accessSupervisedBody}</span>
                      </button>

                      <button
                        ref={readOnlyBtnRef}
                        type="button"
                        role="radio"
                        aria-checked={access === 'read-only'}
                        tabIndex={access === 'read-only' ? 0 : -1}
                        className={`access-card ${
                          access === 'read-only' ? 'access-card-active' : ''
                        }`}
                        onClick={() => setAccess('read-only')}
                        disabled={linking}
                      >
                        <div className="access-card-top">
                          <span className="access-title">
                            {strings.newLink.accessReadOnlyTitle}
                          </span>
                        </div>
                        <span className="access-body">{strings.newLink.accessReadOnlyBody}</span>
                      </button>
                    </div>
                    <p className="field-hint">
                      {strings.newLink.isolationDisclaimer} Outbound links grant one direction only
                      (This device → Teammate).
                    </p>
                  </div>

                  <div className="field">
                    <label htmlFor={pairingCodeId} className="field-label">
                      {strings.newLink.pairingCodeLabel}
                    </label>
                    <div className="secret-input-wrap">
                      <input
                        ref={pairingCodeInputRef}
                        id={pairingCodeId}
                        type={showPairingCode ? 'text' : 'password'}
                        className="input mono input-with-Reveal"
                        value={pairingCode}
                        onChange={(e) => setPairingCode(e.target.value)}
                        placeholder={strings.newLink.pairingCodePlaceholder}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        disabled={linking}
                      />
                      <button
                        type="button"
                        className="secret-toggle"
                        onClick={() => setShowPairingCode((v) => !v)}
                        aria-label={
                          showPairingCode ? strings.newLink.hideSecret : strings.newLink.showSecret
                        }
                        disabled={linking}
                      >
                        {showPairingCode ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <p className="field-hint">
                      {strings.newLink.pairingCodeHint} Separate from any STCP shared secret and
                      relay login credential.
                    </p>
                  </div>

                  {linkError && linkDiagnosis ? (
                    <div role="alert" className="step-error-card">
                      <div className="step-error-top">
                        <span className="step-error-msg">{linkDiagnosis.message}</span>
                      </div>
                      <p className="step-error-hint">{linkDiagnosis.hint}</p>
                      <div className="step-error-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            if (!targetUrl.trim()) {
                              targetUrlInputRef.current?.focus()
                            } else {
                              pairingCodeInputRef.current?.focus()
                            }
                          }}
                        >
                          <span>{linkDiagnosis.retryLabel}</span>
                        </button>
                        {linkDiagnosis.suggestOpenT3 ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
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

                  <div className="form-actions">
                    <button type="submit" className="btn btn-primary" disabled={linking}>
                      <KeyRound size={14} aria-hidden="true" />
                      <span>
                        {linking
                          ? strings.newLink.submittingLinkButton
                          : linkError
                            ? 'Retry T3 Pairing'
                            : strings.newLink.submitLinkButton}
                      </span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="transport-bar">
            <span className="field-label">2. {strings.newLink.transportLabel}</span>
            <div className="segmented" role="group" aria-label={strings.newLink.transportLabel}>
              <button
                type="button"
                className={`segmented-btn ${
                  receivePath === 'direct' ? 'segmented-btn-active' : ''
                }`}
                aria-pressed={receivePath === 'direct'}
                onClick={() => handleSelectReceivePath('direct')}
              >
                {strings.newLink.receivePathDirect}
              </button>
              <button
                type="button"
                className={`segmented-btn ${receivePath === 'stcp' ? 'segmented-btn-active' : ''}`}
                aria-pressed={receivePath === 'stcp'}
                onClick={() => handleSelectReceivePath('stcp')}
              >
                {strings.newLink.receivePathStcp}
              </button>
            </div>
          </div>

          <p className="transport-hint">
            {receivePath === 'direct'
              ? strings.newLink.receiveDirectBody
              : strings.newLink.receiveStcpBody}
          </p>

          <div className="step-block step-block-divider">
            <div className="step-heading-row">
              <h3 className="step-title">
                {receivePath === 'stcp'
                  ? '3. Verify Local T3 Service & Start Receive Tunnel'
                  : '3. Verify Local T3 Service'}
              </h3>
              {receivePath === 'stcp' ? (
                <span className="direction-tag">Credentials 1 & 2 · Relay + STCP Secret</span>
              ) : null}
            </div>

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
                  <RefreshCw size={12} className={refreshing ? 'spin' : ''} aria-hidden="true" />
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

            {receivePath === 'stcp' ? (
              <div className="subform-stack">
                {!snapshot.frpcAvailable ? (
                  <div role="alert" className="inline-alert inline-alert-warn">
                    <span>{strings.newLink.frpcMissingWarning}</span>
                  </div>
                ) : null}

                <RelaySection
                  variant="flow"
                  snapshot={snapshot}
                  onSaveRelay={onSaveRelay}
                  onSaved={onNotice}
                />

                {showRelayCredentialWarning ? (
                  <div role="status" className="inline-alert inline-alert-warn">
                    <span>{formatCredentialMissingNotice(snapshot.platform, relayOfficial)}</span>
                  </div>
                ) : null}

                <form className="subform" onSubmit={handleStartReceiveTunnel}>
                  <div className="two-col-fields">
                    <div className="field">
                      <label htmlFor={receiveNameId} className="field-label">
                        {strings.newLink.tunnelNameLabel}
                      </label>
                      <input
                        ref={receiveNameInputRef}
                        id={receiveNameId}
                        type="text"
                        className="input mono"
                        value={receiveTunnelName}
                        onChange={(e) => setReceiveTunnelName(e.target.value)}
                        placeholder={strings.newLink.tunnelNameReceivePlaceholder}
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        disabled={startingReceiveTunnel || !snapshot.frpcAvailable}
                      />
                    </div>

                    <div className="field">
                      <div className="field-label-row">
                        <label htmlFor={receiveSecretId} className="field-label">
                          {strings.newLink.tunnelSecretLabel}
                        </label>
                        <div className="field-label-tools">
                          <button
                            type="button"
                            className="btn-link btn-link-xs"
                            onClick={handleGenerateReceiveSecret}
                            disabled={startingReceiveTunnel || !snapshot.frpcAvailable}
                          >
                            <Wand2 size={11} aria-hidden="true" />
                            <span>{strings.newLink.generateSecretButton}</span>
                          </button>
                          {receiveTunnelSecret.trim() ? (
                            <button
                              type="button"
                              className="btn-link btn-link-xs"
                              onClick={handleCopyReceiveSecret}
                              disabled={startingReceiveTunnel}
                            >
                              {copiedReceiveSecret ? (
                                <>
                                  <Check size={11} aria-hidden="true" />
                                  <span>{strings.newLink.copiedSecretButton}</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={11} aria-hidden="true" />
                                  <span>{strings.newLink.copySecretButton}</span>
                                </>
                              )}
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <div className="secret-input-wrap">
                        <input
                          ref={receiveSecretInputRef}
                          id={receiveSecretId}
                          type={showReceiveSecret ? 'text' : 'password'}
                          className="input mono input-with-Reveal"
                          value={receiveTunnelSecret}
                          onChange={(e) => {
                            setReceiveTunnelSecret(e.target.value)
                            setCopiedReceiveSecret(false)
                          }}
                          placeholder={strings.newLink.tunnelSecretPlaceholder}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          disabled={startingReceiveTunnel || !snapshot.frpcAvailable}
                        />
                        <button
                          type="button"
                          className="secret-toggle"
                          onClick={() => setShowReceiveSecret((v) => !v)}
                          aria-label={
                            showReceiveSecret
                              ? strings.newLink.hideSecret
                              : strings.newLink.showSecret
                          }
                          disabled={startingReceiveTunnel || !snapshot.frpcAvailable}
                        >
                          {showReceiveSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <p className="field-hint">
                    {strings.newLink.receiveSecretShareHint} Never share your personal relay login
                    credential.
                  </p>

                  <div className="port-target-bar">
                    <span
                      className={
                        snapshot.serviceReady && snapshot.servicePort !== null
                          ? 'mono muted'
                          : 'warn-text'
                      }
                    >
                      {snapshot.serviceReady && snapshot.servicePort !== null
                        ? strings.newLink.servicePortTarget(snapshot.servicePort)
                        : strings.newLink.servicePortAwaitingT3}
                    </span>
                  </div>

                  {receiveTunnelError && receiveTunnelDiagnosis ? (
                    <div role="alert" className="step-error-card">
                      <div className="step-error-top">
                        <span className="step-error-msg">{receiveTunnelDiagnosis.message}</span>
                      </div>
                      <p className="step-error-hint">{receiveTunnelDiagnosis.hint}</p>
                      <div className="step-error-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            if (!snapshot.serviceReady) {
                              onRefresh()
                            } else if (!receiveTunnelName.trim()) {
                              receiveNameInputRef.current?.focus()
                            } else {
                              receiveSecretInputRef.current?.focus()
                            }
                          }}
                        >
                          <span>{receiveTunnelDiagnosis.retryLabel}</span>
                        </button>
                        {receiveTunnelDiagnosis.suggestOpenT3 ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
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

                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn btn-ghost save-profile"
                      disabled={!snapshot.relay}
                      onClick={() =>
                        onProfile({
                          mode: 'save',
                          profile: { name: receiveTunnelName, direction: 'receive' },
                        })
                      }
                    >
                      Save Connection
                    </button>
                    <button
                      type="submit"
                      className="btn btn-secondary"
                      disabled={startingReceiveTunnel || !snapshot.frpcAvailable}
                    >
                      {startingReceiveTunnel
                        ? strings.newLink.startingTunnelButton
                        : receiveTunnelError
                          ? 'Retry Receive Tunnel'
                          : strings.newLink.startReceiveTunnelButton}
                    </button>
                  </div>
                </form>

                {receiveTunnels.length > 0 ? (
                  <div className="mini-tunnel-block">
                    <span className="field-label">{strings.newLink.activeReceiveTunnelsLabel}</span>
                    <ul className="entity-list" role="list">
                      {receiveTunnels.map((tunnel) => {
                        const summary = describeTunnelStatus(tunnel)
                        return (
                          <li key={tunnel.id} className="entity-row entity-row-compact">
                            <div className="entity-main">
                              <div className="entity-title-line">
                                <span className="entity-name mono selectable">{tunnel.name}</span>
                                <span className={`pill ${summary.pillClass}`}>{summary.label}</span>
                                <span className="meta-caption mono">
                                  {strings.tunnels.receiveEndpointLabel(tunnel.localPort)}
                                </span>
                              </div>
                              {summary.isFailed || summary.isReconnecting ? (
                                <p
                                  className={`profile-guidance ${
                                    summary.isFailed ? 'profile-guidance-err' : ''
                                  }`}
                                >
                                  {summary.detail}
                                </p>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() =>
                                summary.isFailed
                                  ? handlePrepareTunnelRetry(tunnel)
                                  : onRequestStopTunnel(tunnel)
                              }
                            >
                              <Square size={11} aria-hidden="true" />
                              <span>
                                {summary.isFailed ? 'Retry…' : strings.tunnels.stopButton}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="step-block step-block-divider">
            <div className="step-heading-row">
              <h3 className="step-title">
                4. Confirm Inbound Permission Scope & Generate Pairing Code
              </h3>
              <span className="direction-tag">One-time T3 code</span>
            </div>

            <div className="existing-links-hint-bar">
              <span>
                <strong>Reconnecting an existing teammate?</strong> Skip generating a new pairing
                code—teammates with a valid T3 link to this device reconnect automatically once
                local T3 (and your receive tunnel, if using STCP) is running.
              </span>
            </div>

            <div className="scope-guide-box">
              <div className="scope-guide-title">
                <span>Supervised access</span>
                <span className="pill pill-accent">Recommended</span>
              </div>
              <span>
                Prefer <strong>Supervised</strong> so you review file edits and command execution in
                T3 Code on this device. Project selection sets the working directory only—it is not
                OS filesystem sandboxing, and inbound access never grants outbound access.
              </span>
            </div>

            <ol className="instruction-steps">
              {strings.newLink.receiveInstructions.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>

            <div className="t3-pair-action-bar">
              <div className="cli-snippet">
                <span className="meta-caption">{strings.newLink.cliCommandLabel}:</span>
                <code className="meta-code selectable">{strings.newLink.cliPairCommand}</code>
                <button type="button" className="btn-inline-copy" onClick={handleCopyPairCli}>
                  {copiedCli ? (
                    <>
                      <Check size={11} aria-hidden="true" />
                      <span>{strings.connections.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy size={11} aria-hidden="true" />
                      <span>{strings.newLink.copyCommand}</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                onClick={onOpenT3}
                disabled={openingT3}
              >
                <span>{strings.toolbar.openT3}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
