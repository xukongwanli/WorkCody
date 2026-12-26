import { useState } from 'react'
import {
  ArrowRight,
  Check,
  Copy,
  Network,
  Plus,
  RefreshCw,
  Square,
} from 'lucide-react'
import type { LinkedEnvironment, Snapshot, Tunnel } from '../bridge'
import { strings } from '../strings'
import { buildVisitorUrl, copyPlainText } from '../utils'
import { SavedConnections, type ProfileAction } from './Profiles'
import { LinkedDevicesView } from './LinkedDevicesView'

export interface ConnectionsPaneProps {
  onProfile: (action: ProfileAction) => void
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

export function ConnectionsPane({
  snapshot,
  onProfile,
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
          <LinkedDevicesView
            links={snapshot.links}
            tunnels={snapshot.tunnels}
            openingT3={openingT3}
            onOpenT3={onOpenT3}
            onRequestUnlink={onRequestUnlink}
          />
        ) : null}
      </section>

      <SavedConnections snapshot={snapshot} onAction={onProfile} />

      <section className="panel" aria-labelledby="active-tunnels-heading">
        <div className="panel-header">
          <div className="panel-heading-group">
            <div className="panel-title-row">
              <h2 id="active-tunnels-heading" className="panel-title">
                {strings.tunnels.heading}
              </h2>
              <span className="count-badge">{snapshot.tunnels.filter(t => t.status === 'running').length} running</span>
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
              } else if (tunnel.status === 'reconnecting') {
                statusLabel = strings.tunnels.statusReconnecting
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
                      {tunnel.direction === 'send' && tunnel.status === 'running' ? (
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
                          {tunnel.status === 'running' ? strings.tunnels.receiveEndpointLabel(tunnel.localPort)
                            : `Loopback port · ${tunnel.localPort}`}
                        </span>
                      )}
                    </div>

                    {tunnel.status === 'failed' ? (
                      <p className="tunnel-failed-hint">{tunnel.error ?? strings.tunnels.failedHint}</p>
                    ) : null}
                  </div>

                  <div className="entity-actions">
                    {!snapshot.profiles.some(p => p.name === tunnel.name && p.direction === tunnel.direction &&
                      p.relay.host === snapshot.relay?.host && p.relay.port === snapshot.relay.port) &&
                      <button className="btn btn-ghost btn-sm" onClick={() =>
                        onProfile({mode:'save',profile:{name:tunnel.name,direction:tunnel.direction}})}>Save Connection</button>}
                    {tunnel.status === 'failed' && (
                      <button className="btn btn-secondary btn-sm" onClick={() => {
                        if (snapshot.relay) onProfile({
                          mode: 'reconnect',
                          profile: { ...tunnel, label: tunnel.name, relay: snapshot.relay },
                        })
                      }}>
                        {strings.app.retry}
                      </button>
                    )}
                    {tunnel.direction === 'send' && tunnel.status === 'running' &&
                      !snapshot.links.some(link => link.tunnelName === tunnel.name && !link.expired) ? (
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
