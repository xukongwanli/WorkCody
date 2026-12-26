import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import type { Tunnel } from '../bridge.ts'
import { strings } from '../strings.ts'
import { copyPlainText } from '../utils.ts'

export interface ReceivePairingGuideCardProps {
  tunnel: Tunnel | null
  tunnelName: string
  serviceReady: boolean
  servicePort: number | null
  openingT3: boolean
  onOpenT3: () => void
}

export function ReceivePairingGuideCard({
  tunnel,
  tunnelName,
  serviceReady,
  servicePort,
  openingT3,
  onOpenT3,
}: ReceivePairingGuideCardProps) {
  const [copiedCli, setCopiedCli] = useState(false)

  const handleCopyPairCli = async () => {
    const ok = await copyPlainText(strings.newLink.cliPairCommand)
    if (ok) {
      setCopiedCli(true)
      window.setTimeout(() => setCopiedCli(false), 1600)
    }
  }

  return (
    <div className="pairing-stage-card">
      <div className="step-heading-row">
        <h4 className="step-title">Receive Tasks · Share T3 Pairing Code</h4>
        <span className={`pill ${tunnel?.status === 'running' ? 'pill-ok' : 'pill-neutral'}`}>
          {tunnel?.status === 'running'
            ? 'Forwarding Local T3'
            : tunnel
              ? `Tunnel ${tunnel.status}`
              : 'Tunnel stopped'}
        </span>
      </div>

      <p className="field-hint">
        Tunnel <code className="meta-code selectable">{tunnelName}</code>
        {tunnel?.status === 'running' && serviceReady && servicePort !== null
          ? ` forwards verified local T3 (127.0.0.1:${servicePort}).`
          : ' needs a running tunnel and local T3 service.'}{' '}
        Teammates who already have a valid T3 Link to this device reconnect without a new code.
      </p>

      <div className="scope-guide-box">
        <div className="scope-guide-title">
          <span>Supervised access</span>
          <span className="pill pill-accent">Recommended</span>
        </div>
        <span>
          Review the scopes in T3 Code before issuing a code. Ask the sender to select
          <strong> Supervised</strong> for work that needs approvals. A project folder sets the
          working directory and does not isolate the filesystem.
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
          <button type="button" className="btn-inline-copy" onClick={() => void handleCopyPairCli()}>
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
          className="btn btn-primary btn-sm"
          onClick={onOpenT3}
          disabled={openingT3}
        >
          <span>{strings.toolbar.openT3}</span>
          <ExternalLink size={12} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
