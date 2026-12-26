import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import type {
  LinkedEnvironment,
  LinkInput,
  Snapshot,
  Tunnel,
  VerifiedTunnel,
} from '../bridge.ts'
import { strings } from '../strings.ts'
import { extractErrorMessage, validatePairingCode } from '../utils.ts'
import {
  classifyStepFailure,
  didVerifiedTargetChange,
  formatAccessScopeLabel,
  type VerificationRecord,
} from './connectionWizard.ts'

export interface SendTunnelPairingCardProps {
  tunnel: Tunnel | null
  tunnelName: string
  snapshot: Snapshot
  verification: VerificationRecord | null
  onVerifyTunnel: (tunnelId: string) => Promise<VerifiedTunnel | null>
  onLink: (input: LinkInput) => Promise<void>
  onOpenT3: () => void
  openingT3: boolean
  onRequestUnlink?: (env: LinkedEnvironment) => void
  onLinked?: (label: string) => void
}

export function SendTunnelPairingCard({
  tunnel,
  tunnelName,
  snapshot,
  verification,
  onVerifyTunnel,
  onLink,
  onOpenT3,
  openingT3,
  onRequestUnlink,
  onLinked,
}: SendTunnelPairingCardProps) {
  const pairingCodeId = useId()
  const pairingCodeInputRef = useRef<HTMLInputElement | null>(null)
  const supervisedBtnRef = useRef<HTMLButtonElement | null>(null)
  const readOnlyBtnRef = useRef<HTMLButtonElement | null>(null)
  const autoProbedTunnelIdRef = useRef<string | null>(null)
  const previousVerifiedRef = useRef<VerifiedTunnel | null>(null)

  const [pairingCode, setPairingCode] = useState('')
  const [showPairingCode, setShowPairingCode] = useState(false)
  const [access, setAccess] = useState<LinkInput['access']>('approval-required')
  const [linking, setLinking] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [targetChangeNotice, setTargetChangeNotice] = useState<string | null>(null)

  const runningTunnel = tunnel?.status === 'running' ? tunnel : null

  useEffect(() => {
    setPairingCode('')
    setShowPairingCode(false)
    setLinkError(null)
    setTargetChangeNotice(null)
    setAccess('approval-required')
  }, [runningTunnel?.id])

  // Automatically verify peer T3 reachability once a running Send tunnel appears.
  useEffect(() => {
    if (!runningTunnel) {
      autoProbedTunnelIdRef.current = null
      previousVerifiedRef.current = null
      setPairingCode('')
      setShowPairingCode(false)
      return
    }
    if (verification && verification.status !== 'checking') autoProbedTunnelIdRef.current = null
    if (!verification && autoProbedTunnelIdRef.current !== runningTunnel.id) {
      autoProbedTunnelIdRef.current = runningTunnel.id
      void onVerifyTunnel(runningTunnel.id)
    }
  }, [runningTunnel, verification, onVerifyTunnel])

  // Clear any entered pairing code immediately if the verified target environment changes.
  useEffect(() => {
    if (verification?.status !== 'verified') {
      return
    }
    const currentTarget = verification.target
    if (didVerifiedTargetChange(previousVerifiedRef.current, currentTarget)) {
      setPairingCode('')
      setShowPairingCode(false)
      setLinkError(null)
      setTargetChangeNotice(
        `Target environment changed to "${currentTarget.label}" (${currentTarget.environmentId}). Previous input was cleared—confirm the new target before pairing.`,
      )
    }
    previousVerifiedRef.current = currentTarget
  }, [verification])

  if (!runningTunnel) {
    return (
      <div className="pairing-stage-card">
        <div className="step-heading-row">
          <h4 className="step-title">Send Tasks · Pair with T3</h4>
          <span className="pill pill-neutral">
            {tunnel ? `Tunnel ${tunnel.status}` : 'Tunnel stopped'}
          </span>
        </div>
        <p className="field-hint">
          Start or reconnect Send tunnel <code className="meta-code selectable">{tunnelName}</code>{' '}
          first. WorkCody verifies your teammate’s T3 environment over the running tunnel before
          accepting a pairing code.
        </p>
      </div>
    )
  }

  const isChecking = !verification || verification.status === 'checking'

  if (isChecking) {
    return (
      <div className="pairing-stage-card" role="status" aria-live="polite">
        <div className="step-heading-row">
          <h4 className="step-title">Verifying Peer T3 Environment…</h4>
          <span className="pill pill-neutral">
            <RefreshCw size={11} className="spin" aria-hidden="true" /> Checking
          </span>
        </div>
        <p className="field-hint">
          Send tunnel <code className="meta-code selectable">{runningTunnel.name}</code> is running
          on local port <span className="mono">127.0.0.1:{runningTunnel.localPort}</span>. Confirming
          that your teammate’s Receive tunnel and T3 service respond…
        </p>
      </div>
    )
  }

  if (verification.status === 'failed') {
    const diag = classifyStepFailure('verify', verification.error, snapshot.platform)
    return (
      <div className="pairing-stage-card">
        <div className="step-heading-row">
          <h4 className="step-title">Send Tasks · Peer Not Verified Yet</h4>
          <span className="pill pill-warn">Unverified</span>
        </div>
        <div role="alert" className="step-error-card">
          <div className="step-error-top">
            <span className="step-error-msg">{diag.message}</span>
          </div>
          <p className="step-error-hint">{diag.hint}</p>
          <div className="step-error-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void onVerifyTunnel(runningTunnel.id)}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>{strings.tunnels.verifyTarget}</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  const verifiedTarget = verification.target
  const hasValidExistingLink = verifiedTarget.access !== null
  const matchingExpiredLink = snapshot.links.find(
    (l) => l.id === verifiedTarget.environmentId && l.expired,
  )

  if (hasValidExistingLink) {
    return (
      <div className="skip-pairing-card" role="status">
        <div className="skip-pairing-head">
          <div className="skip-pairing-title-row">
            <CheckCircle2 size={16} aria-hidden="true" />
            <h4 className="skip-pairing-title">Use Existing T3 Link</h4>
            <span
              className="pill pill-ok wizard-truncate-pill"
              title={`Linked · ${verifiedTarget.label}`}
            >
              Linked · {verifiedTarget.label}
            </span>
            <span className="pill pill-neutral">
              {formatAccessScopeLabel(verifiedTarget.access)}
            </span>
          </div>
        </div>

        <p className="skip-pairing-body">
          Verified peer <strong>{verifiedTarget.label}</strong> (
          <code className="meta-code selectable">{verifiedTarget.environmentId}</code>) over Send
          tunnel <code className="meta-code selectable">{runningTunnel.name}</code>. T3 Code already
          has an active outbound link for this environment—no new pairing code is required.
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
              onClick={() => void onVerifyTunnel(runningTunnel.id)}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>{strings.tunnels.verifyTarget}</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setLinkError(null)
    setTargetChangeNotice(null)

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
        id: runningTunnel.id,
        environmentId: verifiedTarget.environmentId,
        code: codeValue,
        access,
      })
      await onVerifyTunnel(runningTunnel.id)
      onLinked?.(verifiedTarget.label)
    } catch (err) {
      setLinkError(extractErrorMessage(err, strings.errors.linkFailed, [codeValue]))
      void onVerifyTunnel(runningTunnel.id)
    } finally {
      setLinking(false)
    }
  }

  const linkDiagnosis = linkError
    ? classifyStepFailure('pairing', linkError, snapshot.platform)
    : null

  return (
    <div className="pairing-stage-card">
      <div className="step-heading-row">
        <h4 className="step-title">Send Tasks → Pair with T3</h4>
        <span className="pill pill-ok">Peer Verified</span>
      </div>

      <div className="verified-target-box">
        <div className="verified-target-main">
          <ShieldCheck size={15} aria-hidden="true" className="callout-icon" />
          <div>
            <strong>{verifiedTarget.label}</strong>
            <div className="field-hint">
              Environment ID:{' '}
              <code className="meta-code selectable">{verifiedTarget.environmentId}</code> · Tunnel{' '}
              <code className="meta-code selectable">{runningTunnel.name}</code>
            </div>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={linking}
          onClick={() => void onVerifyTunnel(runningTunnel.id)}
        >
          <RefreshCw size={12} aria-hidden="true" />
          <span>Recheck</span>
        </button>
      </div>

      {targetChangeNotice ? (
        <div role="alert" className="inline-alert inline-alert-warn">
          <span>{targetChangeNotice}</span>
        </div>
      ) : null}

      {matchingExpiredLink ? (
        <div role="status" className="inline-alert inline-alert-warn">
          <span>
            Previous T3 session for <strong>{matchingExpiredLink.name}</strong> expired. Unlink it
            first if needed, or paste a fresh one-time pairing code below.
          </span>
          {onRequestUnlink ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onRequestUnlink(matchingExpiredLink)}
            >
              {strings.connections.unlinkButton}
            </button>
          ) : null}
        </div>
      ) : null}

      <form className="subform" onSubmit={handleSubmit}>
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
                <span className="access-title">{strings.newLink.accessSupervisedTitle}</span>
                <span className="pill pill-accent">{strings.newLink.accessSupervisedBadge}</span>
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
          <p className="field-hint">
            {strings.newLink.isolationDisclaimer} Authorizes This device → {verifiedTarget.label}{' '}
            only.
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
              aria-label={showPairingCode ? strings.newLink.hideSecret : strings.newLink.showSecret}
              disabled={linking}
            >
              {showPairingCode ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <p className="field-hint">{strings.newLink.pairingCodeHint}</p>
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
                onClick={() => pairingCodeInputRef.current?.focus()}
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
    </div>
  )
}
