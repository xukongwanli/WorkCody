import { useState } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Link2Off,
  Network,
  Plus,
  RefreshCw,
  Square,
} from 'lucide-react'
import type { LinkedEnvironment, Snapshot, Tunnel } from '../bridge'
import { strings } from '../strings'
import { buildVisitorUrl, copyPlainText } from '../utils'

export interface ConnectionsPaneProps {
  snapshot: Snapshot
  refreshing: boolean
  openingT3: boolean
  onRefresh: () => void
  onOpenT3: () => void
  onOpenNewConnection: () => void
  onOpenNewStcpTunnel: () => void
  onPairWithVisitorUrl: (visitorUrl: string) => void
  onRequestUnlink: (env: LinkedEnvironment) => void
  onRequestStopTunnel: (tunnel: Tunnel) => void
}

function formatAccessLabel(access: string | null): string {
  if (!access) {
    return strings.connections.accessUnspecified
  }
  if (access === 'approval-required') {
    return strings.connections.accessSupervised
  }
  if (access === 'read-only') {
    return strings.connections.accessReadOnly
  }
  return access
}

export function ConnectionsPane({
  snapshot,
  refreshing,
  openingT3,
  onRefresh,
  onOpenT3,
  onOpenNewConnection,
  onOpenNewStcpTunnel,
  onPairWithVisitorUrl,
  onRequestUnlink,
  onRequestStopTunnel,
}: ConnectionsPaneProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyPlainText(value)
    if (ok) {
      setCopiedKey(key)
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current))
      }, 1600)
    }
  }

  return (
    <div className="pane-stack">
      <section className="panel" aria-labelledby="outbound-links-heading">
        <div className="panel-header">
          <div className="panel-heading-group">
            <div className="panel-title-row">
              <h2 id="outbound-links-heading" className="panel-title">
                {strings.connections.outboundHeading}
              </h2>
              <span className="count-badge">{snapshot.links.length}</span>
              <span className="direction-tag">{strings.connections.outboundDirectionBadge}</span>
            </div>
            <p className="panel-subtitle">{strings.connections.outboundDescription}</p>
          </div>
          {snapshot.links.length > 0 && <button type="button" className="btn btn-primary btn-sm" onClick={onOpenNewConnection}>
            <Plus size={14} aria-hidden="true" />
            <span>{strings.connections.newLinkButton}</span>
          </button>}
        </div>

        {snapshot.linksError ? (
          <div role="alert" className="inline-alert inline-alert-error">
            <div className="inline-alert-content">
              <strong className="inline-alert-title">{strings.connections.linksErrorTitle}</strong>
              <span className="inline-alert-body selectable">{snapshot.linksError}</span>
            </div>
            <div className="inline-alert-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onRefresh}
                disabled={refreshing}
              >
                <RefreshCw size={13} className={refreshing ? 'spin' : ''} aria-hidden="true" />
                <span>{strings.app.retry}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onOpenT3}
                disabled={openingT3}
              >
                <span>{strings.connections.useInT3}</span>
              </button>
            </div>
          </div>
        ) : null}

        {snapshot.links.length === 0 && !snapshot.linksError ? (
          <div className="empty-card">
            <div className="empty-icon" aria-hidden="true">
              <Network size={20} />
            </div>
            <h3 className="empty-title">{strings.connections.emptyTitle}</h3>
            <p className="empty-body">{strings.connections.emptyBody}</p>
            <button type="button" className="btn btn-primary" onClick={onOpenNewConnection}>
              <Plus size={14} aria-hidden="true" />
              <span>{strings.connections.emptyAction}</span>
            </button>
          </div>
        ) : null}

        {snapshot.links.length > 0 ? (
          <ul className="entity-list" role="list">
            {snapshot.links.map((env) => {
              const idCopyKey = `env:${env.id}`
              const isCopied = copiedKey === idCopyKey

              const isExpired = env.expired
              let reachClass = 'pill-neutral'
              let reachLabel = strings.connections.reachableUnknown
              if (isExpired) {
                reachClass = 'pill-warn'
                reachLabel = strings.connections.reachableExpired
              } else if (env.reachable === true) {
                reachClass = 'pill-ok'
                reachLabel = strings.connections.reachableTrue
              } else if (env.reachable === false) {
                reachClass = 'pill-err'
                reachLabel = strings.connections.reachableFalse
              }

              return (
                <li key={env.id} className="entity-row">
                  <div className="entity-main">
                    <div className="entity-title-line">
                      <span className="entity-name selectable">{env.name}</span>
                      <span className={`pill ${reachClass}`}>{reachLabel}</span>
                      <span className="pill pill-subtle">{formatAccessLabel(env.access)}</span>
                    </div>
                    <div className="entity-meta-line">
                      <span className="meta-caption">{strings.connections.envIdLabel}:</span>
                      <code className="meta-code selectable">{env.id}</code>
                      <button
                        type="button"
                        className="btn-inline-copy"
                        onClick={() => handleCopy(idCopyKey, env.id)}
                        aria-label={`${strings.connections.copyId} ${env.name}`}
                      >
                        {isCopied ? (
                          <>
                            <Check size={11} aria-hidden="true" />
                            <span>{strings.connections.copied}</span>
                          </>
                        ) : (
                          <>
                            <Copy size={11} aria-hidden="true" />
                            <span>{strings.connections.copyId}</span>
                          </>
                        )}
                      </button>
                    </div>
                    {isExpired ? (
                      <p className="tunnel-failed-hint">{strings.connections.expiredHint}</p>
                    ) : null}
                  </div>

                  <div className="entity-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={onOpenT3}
                      disabled={openingT3}
                    >
                      <span>{strings.connections.useInT3}</span>
                      <ExternalLink size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => onRequestUnlink(env)}
                    >
                      <Link2Off size={12} aria-hidden="true" />
                      <span>{strings.connections.unlinkButton}</span>
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="active-tunnels-heading">
        <div className="panel-header">
          <div className="panel-heading-group">
            <div className="panel-title-row">
              <h2 id="active-tunnels-heading" className="panel-title">
                {strings.tunnels.heading}
              </h2>
              <span className="count-badge">{snapshot.tunnels.length}</span>
            </div>
            <p className="panel-subtitle">{strings.tunnels.subheading}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenNewStcpTunnel}
          >
            <span>{strings.tunnels.newTunnelAction}</span>
          </button>
        </div>

        {snapshot.tunnels.length === 0 ? (
          <div className="quiet-empty-row">
            <span>{strings.tunnels.emptyText}</span>
          </div>
        ) : (
          <ul className="entity-list" role="list">
            {snapshot.tunnels.map((tunnel) => {
              const visitorUrl = buildVisitorUrl(tunnel.localPort)
              const urlCopyKey = `tunnel:${tunnel.id}`
              const isUrlCopied = copiedKey === urlCopyKey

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
                <li key={tunnel.id} className="entity-row">
                  <div className="entity-main">
                    <div className="entity-title-line">
                      <span className="entity-name mono selectable">{tunnel.name}</span>
                      <span className="direction-tag">
                        {tunnel.direction === 'send'
                          ? strings.tunnels.directionSend
                          : strings.tunnels.directionReceive}
                      </span>
                      <span className={`pill ${statusClass}`}>{statusLabel}</span>
                    </div>

                    <div className="entity-meta-line">
                      {tunnel.direction === 'send' ? (
                        <>
                          <span className="meta-caption">
                            {strings.tunnels.visitorEndpointLabel}:
                          </span>
                          <code className="meta-code selectable">{visitorUrl}</code>
                          <button
                            type="button"
                            className="btn-inline-copy"
                            onClick={() => handleCopy(urlCopyKey, visitorUrl)}
                          >
                            {isUrlCopied ? (
                              <>
                                <Check size={11} aria-hidden="true" />
                                <span>{strings.tunnels.copiedUrl}</span>
                              </>
                            ) : (
                              <>
                                <Copy size={11} aria-hidden="true" />
                                <span>{strings.tunnels.copyUrl}</span>
                              </>
                            )}
                          </button>
                        </>
                      ) : (
                        <span className="meta-caption mono selectable">
                          {strings.tunnels.receiveEndpointLabel(tunnel.localPort)}
                        </span>
                      )}
                    </div>

                    {tunnel.status === 'failed' ? (
                      <p className="tunnel-failed-hint">{strings.tunnels.failedHint}</p>
                    ) : null}
                  </div>

                  <div className="entity-actions">
                    {tunnel.direction === 'send' && tunnel.status === 'running' ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onPairWithVisitorUrl(visitorUrl)}
                      >
                        <span>{strings.tunnels.useForLink}</span>
                        <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      onClick={() => onRequestStopTunnel(tunnel)}
                    >
                      <Square size={11} aria-hidden="true" />
                      <span>{strings.tunnels.stopButton}</span>
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="checklist-card" aria-labelledby="checklist-heading">
        <h3 id="checklist-heading" className="checklist-title">
          {strings.connections.checklistHeading}
        </h3>
        <ul className="checklist-list">
          {strings.connections.checklistItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}
