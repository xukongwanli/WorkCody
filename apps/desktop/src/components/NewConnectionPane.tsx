import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Square,
  Wand2,
} from 'lucide-react'
import type {
  Direction,
  LinkInput,
  Relay,
  Snapshot,
  Tunnel,
  TunnelInput,
} from '../bridge'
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

  const pairingCodeInputRef = useRef<HTMLInputElement | null>(null)
  const sendCardBtnRef = useRef<HTMLButtonElement | null>(null)
  const receiveCardBtnRef = useRef<HTMLButtonElement | null>(null)
  const supervisedBtnRef = useRef<HTMLButtonElement | null>(null)
  const readOnlyBtnRef = useRef<HTMLButtonElement | null>(null)

  const [direction, setDirection] = useState<Direction>(defaults.direction)
  const [sendTransport, setSendTransport] = useState<'direct' | 'stcp'>(defaults.transport)
  const [receivePath, setReceivePath] = useState<'direct' | 'stcp'>(defaults.transport)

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

  // Wipe all transient secrets on unmount
  useEffect(() => {
    return () => {
      setSendTunnelSecret('')
      setPairingCode('')
      setReceiveTunnelSecret('')
    }
  }, [])

  const clearAllSecrets = () => {
    setSendTunnelSecret('')
    setShowSendSecret(false)
    setPairingCode('')
    setShowPairingCode(false)
    setReceiveTunnelSecret('')
    setShowReceiveSecret(false)
    setCopiedReceiveSecret(false)
  }

  // Never carry a typed secret over to a newly selected relay.
  useEffect(() => {
    clearAllSecrets()
  }, [snapshot.relay?.host, snapshot.relay?.port])

  const handleSelectDirection = (next: Direction) => {
    if (next === direction) {
      return
    }
    clearAllSecrets()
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

  const sendTunnels = snapshot.tunnels.filter(
    (t) => t.direction === 'send' && t.status === 'running',
  )
  const receiveTunnels = snapshot.tunnels.filter((t) => t.direction === 'receive')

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
      return
    }

    const secretCheck = validateTunnelSecret(sendTunnelSecret)
    if (!secretCheck.ok) {
      setSendTunnelError(
        secretCheck.reason === 'empty'
          ? strings.validation.tunnelSecretRequired
          : strings.validation.tunnelSecretInvalid,
      )
      return
    }
    const secretValue = secretCheck.secret

    setStartingSendTunnel(true)
    try {
      const updated = await onStartTunnel({
        direction: 'send',
        name: nameCheck.name,
        secret: secretValue,
        expectedRelay: snapshot.relay,
      })
      setSendTunnelSecret('')
      setShowSendSecret(false)
      setSendTunnelName('')

      const matched = updated.tunnels.find(
        (t) => t.direction === 'send' && t.name === nameCheck.name && t.status === 'running',
      )
      if (!matched) throw new Error(strings.errors.startTunnelFailed)
      if (matched) {
        const visitorUrl = buildVisitorUrl(matched.localPort)
        setTargetUrl(visitorUrl)
        onNotice(strings.newLink.sendTunnelStartedNotice(nameCheck.name, visitorUrl))
        window.setTimeout(() => {
          pairingCodeInputRef.current?.focus()
        }, 20)
      }
    } catch (err) {
      setSendTunnelError(
        extractErrorMessage(err, strings.errors.startTunnelFailed, [secretValue]),
      )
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
      return
    }

    const codeCheck = validatePairingCode(pairingCode)
    if (!codeCheck.ok) {
      setLinkError(
        codeCheck.reason === 'empty'
          ? strings.validation.pairingCodeRequired
          : strings.validation.pairingCodeInvalid,
      )
      return
    }
    const codeValue = codeCheck.code

    setLinking(true)
    try {
      await onLink({
        url: urlCheck.normalized,
        code: codeValue,
        access,
      })
      setPairingCode('')
      setShowPairingCode(false)
      setTargetUrl('')
      onLinkedSuccess(strings.newLink.linkSuccessNotice)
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
      return
    }

    const secretCheck = validateTunnelSecret(receiveTunnelSecret)
    if (!secretCheck.ok) {
      setReceiveTunnelError(
        secretCheck.reason === 'empty'
          ? strings.validation.tunnelSecretRequired
          : strings.validation.tunnelSecretInvalid,
      )
      return
    }
    const secretValue = secretCheck.secret

    setStartingReceiveTunnel(true)
    try {
      await onStartTunnel({
        direction: 'receive',
        name: nameCheck.name,
        secret: secretValue,
        expectedRelay: snapshot.relay,
        servicePort: snapshot.servicePort,
      })
      setReceiveTunnelSecret('')
      setShowReceiveSecret(false)
      setCopiedReceiveSecret(false)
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

  return (
    <div className="pane-stack">
      <section className="panel">
        <div className="panel-header-simple">
          <h2 className="panel-title">{strings.newLink.heading}</h2>
          <p className="panel-subtitle">{strings.newLink.subheading}</p>
        </div>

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

        <div className="one-way-callout">
          <ShieldCheck size={15} aria-hidden="true" className="callout-icon" />
          <span>{strings.newLink.oneWayNotice}</span>
        </div>
      </section>

      {direction === 'send' ? (
        <section className="panel">
          <div className="transport-bar">
            <span className="field-label">{strings.newLink.transportLabel}</span>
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
            <div className="step-block">
              <h3 className="step-title">{strings.newLink.stcpSendStepTitle}</h3>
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

              {sendTunnels.length > 0 ? (
                <div className="chip-bar">
                  <span className="chip-bar-label">{strings.newLink.existingSendTunnelsLabel}</span>
                  <div className="chip-list">
                    {sendTunnels.map((tunnel) => {
                      const url = buildVisitorUrl(tunnel.localPort)
                      return (
                        <button
                          key={tunnel.id}
                          type="button"
                          className={`chip ${targetUrl === url ? 'chip-active' : ''}`}
                          onClick={() => {
                            setTargetUrl(url)
                            pairingCodeInputRef.current?.focus()
                          }}
                        >
                          {strings.newLink.useExistingVisitor(tunnel.name, url)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              <form className="subform" onSubmit={handleStartSendTunnel}>
                <div className="two-col-fields">
                  <div className="field">
                    <label htmlFor={sendNameId} className="field-label">
                      {strings.newLink.tunnelNameLabel}
                    </label>
                    <input
                      id={sendNameId}
                      type="text"
                      className="input mono"
                      value={sendTunnelName}
                      onChange={(e) => setSendTunnelName(e.target.value)}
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

                <p className="field-hint">{strings.newLink.secretMemoryNote}</p>

                {sendTunnelError ? (
                  <div role="alert" className="inline-alert inline-alert-error">
                    <span>{sendTunnelError}</span>
                  </div>
                ) : null}

                <div className="form-actions">
                  <button type="button" className="btn btn-ghost save-profile" disabled={!snapshot.relay}
                    onClick={() => onProfile({mode:'save', profile:{name: sendTunnelName, direction:'send'}})}>
                    Save Connection
                  </button>
                  <button
                    type="submit"
                    className="btn btn-secondary"
                    disabled={startingSendTunnel || !snapshot.frpcAvailable}
                  >
                    {startingSendTunnel
                      ? strings.newLink.startingTunnelButton
                      : strings.newLink.startSendTunnelButton}
                  </button>
                </div>
              </form>
            </div>
          ) : null}

          <div className={sendTransport === 'stcp' ? 'step-block step-block-divider' : 'step-block'}>
            <h3 className="step-title">
              {sendTransport === 'stcp'
                ? strings.newLink.pairStepTitleStcp
                : strings.newLink.pairStepTitleDirect}
            </h3>

            <form className="subform" onSubmit={handleSubmitLink}>
              <div className="field">
                <label htmlFor={targetUrlId} className="field-label">
                  {strings.newLink.targetUrlLabel}
                </label>
                <input
                  id={targetUrlId}
                  type="text"
                  className="input mono"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder={strings.newLink.targetUrlPlaceholder}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={linking}
                />
                {sendTransport === 'direct' && sendTunnels.length > 0 ? (
                  <div className="chip-bar chip-bar-tight">
                    <span className="chip-bar-label">{strings.newLink.quickPickTunnelLabel}</span>
                    <div className="chip-list">
                      {sendTunnels.map((tunnel) => {
                        const url = buildVisitorUrl(tunnel.localPort)
                        return (
                          <button
                            key={tunnel.id}
                            type="button"
                            className={`chip ${targetUrl === url ? 'chip-active' : ''}`}
                            onClick={() => {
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
                <p className="field-hint">{strings.newLink.pairingCodeHint}</p>
              </div>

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
                    className={`access-card ${access === 'read-only' ? 'access-card-active' : ''}`}
                    onClick={() => setAccess('read-only')}
                    disabled={linking}
                  >
                    <div className="access-card-top">
                      <span className="access-title">{strings.newLink.accessReadOnlyTitle}</span>
                    </div>
                    <span className="access-body">{strings.newLink.accessReadOnlyBody}</span>
                  </button>
                </div>
                <p className="field-hint">{strings.newLink.isolationDisclaimer}</p>
              </div>

              {linkError ? (
                <div role="alert" className="inline-alert inline-alert-error">
                  <span>{linkError}</span>
                </div>
              ) : null}

              <div className="form-actions">
                <button type="submit" className="btn btn-primary" disabled={linking}>
                  <KeyRound size={14} aria-hidden="true" />
                  <span>
                    {linking
                      ? strings.newLink.submittingLinkButton
                      : strings.newLink.submitLinkButton}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </section>
      ) : (
        <section className="panel">
          <div className="step-block">
            <h3 className="step-title">{strings.newLink.receiveStep1Title}</h3>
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
          </div>

          <div className="step-block step-block-divider">
            <div className="transport-bar">
              <h3 className="step-title">{strings.newLink.receiveStep2Title}</h3>
              <div
                className="segmented"
                role="group"
                aria-label={strings.newLink.receiveStep2Title}
              >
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
                  className={`segmented-btn ${
                    receivePath === 'stcp' ? 'segmented-btn-active' : ''
                  }`}
                  aria-pressed={receivePath === 'stcp'}
                  onClick={() => handleSelectReceivePath('stcp')}
                >
                  {strings.newLink.receivePathStcp}
                </button>
              </div>
            </div>

            {receivePath === 'direct' ? (
              <p className="step-desc">{strings.newLink.receiveDirectBody}</p>
            ) : (
              <div className="subform-stack">
                <p className="step-desc">{strings.newLink.receiveStcpBody}</p>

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

                <form className="subform" onSubmit={handleStartReceiveTunnel}>
                  <div className="two-col-fields">
                    <div className="field">
                      <label htmlFor={receiveNameId} className="field-label">
                        {strings.newLink.tunnelNameLabel}
                      </label>
                      <input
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

                  <p className="field-hint">{strings.newLink.receiveSecretShareHint}</p>

                  <div className="port-target-bar">
                    <span className={snapshot.serviceReady && snapshot.servicePort !== null ? 'mono muted' : 'warn-text'}>
                      {snapshot.serviceReady && snapshot.servicePort !== null
                        ? strings.newLink.servicePortTarget(snapshot.servicePort)
                        : strings.newLink.servicePortAwaitingT3}
                    </span>
                  </div>

                  {receiveTunnelError ? (
                    <div role="alert" className="inline-alert inline-alert-error">
                      <span>{receiveTunnelError}</span>
                    </div>
                  ) : null}

                  <div className="form-actions">
                    <button type="button" className="btn btn-ghost save-profile" disabled={!snapshot.relay}
                      onClick={() => onProfile({mode:'save', profile:{name: receiveTunnelName, direction:'receive'}})}>
                      Save Connection
                    </button>
                    <button
                      type="submit"
                      className="btn btn-secondary"
                      disabled={startingReceiveTunnel || !snapshot.frpcAvailable}
                    >
                      {startingReceiveTunnel
                        ? strings.newLink.startingTunnelButton
                        : strings.newLink.startReceiveTunnelButton}
                    </button>
                  </div>
                </form>

                {receiveTunnels.length > 0 ? (
                  <div className="mini-tunnel-block">
                    <span className="field-label">{strings.newLink.activeReceiveTunnelsLabel}</span>
                    <ul className="entity-list" role="list">
                      {receiveTunnels.map((tunnel) => {
                        let statusClass = 'pill-warn'
                        let statusLabel = strings.tunnels.statusStarting
                        if (tunnel.status === 'running') {
                          statusClass = 'pill-ok'
                          statusLabel = strings.tunnels.statusRunning
                        } else if (tunnel.status === 'failed') {
                          statusClass = 'pill-err'
                          statusLabel = strings.tunnels.statusFailed
                        }

                        return (
                          <li key={tunnel.id} className="entity-row entity-row-compact">
                            <div className="entity-main">
                              <div className="entity-title-line">
                                <span className="entity-name mono selectable">{tunnel.name}</span>
                                <span className={`pill ${statusClass}`}>{statusLabel}</span>
                                <span className="meta-caption mono">
                                  {strings.tunnels.receiveEndpointLabel(tunnel.localPort)}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => onRequestStopTunnel(tunnel)}
                            >
                              <Square size={11} aria-hidden="true" />
                              <span>{strings.tunnels.stopButton}</span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div className="step-block step-block-divider">
            <h3 className="step-title">{strings.newLink.receiveStep3Title}</h3>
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
