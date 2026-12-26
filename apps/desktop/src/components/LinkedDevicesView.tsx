import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  KeyRound,
  Link2Off,
  Pencil,
  Plug,
  RefreshCw,
  Server,
  Square,
  Trash2,
} from 'lucide-react'
import type {
  LinkedEnvironment,
  LinkInput,
  Snapshot,
  Tunnel,
  VerifiedTunnel,
} from '../bridge.ts'
import { strings } from '../strings.ts'
import { copyPlainText } from '../utils.ts'
import {
  formatAccessScopeLabel,
  resolveGuestState,
  type PeerGroup,
  type VerificationRecord,
} from './connectionWizard.ts'
import type { ProfileAction, ReconnectLegTarget } from './Profiles'
import { ReceivePairingGuideCard } from './ReceivePairingGuideCard'
import { SendTunnelPairingCard } from './SendTunnelPairingCard'
import './LinkedDevicesView.css'

export interface LinkedDevicesViewProps {
  groups: readonly PeerGroup[]
  snapshot: Snapshot
  elapsedSec: number
  verifications: Readonly<Record<string, VerificationRecord>>
  openingT3: boolean
  refreshing: boolean
  onRefresh: () => void
  onOpenT3: () => void
  onVerifyTunnel: (tunnelId: string) => Promise<VerifiedTunnel | null>
  onLink: (input: LinkInput) => Promise<void>
  onProfile: (action: ProfileAction) => void
  onRequestUnlink: (env: LinkedEnvironment) => void
  onRequestStopTunnels: (tunnels: Tunnel[], label: string) => void
}

function normalizeText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function formatLastConnected(
  rawIso: string | null | undefined,
): { iso: string; formatted: string } | null {
  const clean = normalizeText(rawIso)
  if (!clean) return null
  const date = new Date(clean)
  if (Number.isNaN(date.getTime())) return null
  const formatted = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
  return { iso: clean, formatted }
}

function formatT3Version(rawVersion: string | null | undefined): string | null {
  const clean = normalizeText(rawVersion)
  if (!clean) return null
  return strings.readiness.versionDetected(clean)
}

function modeBadgeText(mode: PeerGroup['mode']): string {
  if (mode === 'two-way') return 'Two-way'
  if (mode === 'send') return 'Send Tasks'
  if (mode === 'receive') return 'Receive Tasks'
  return 'T3 Link'
}

export function LinkedDevicesView({
  groups,
  snapshot,
  elapsedSec,
  verifications,
  openingT3,
  refreshing,
  onRefresh,
  onOpenT3,
  onVerifyTunnel,
  onLink,
  onProfile,
  onRequestUnlink,
  onRequestStopTunnels,
}: LinkedDevicesViewProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const detailHeadingId = useId()

  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const backButtonRef = useRef<HTMLButtonElement | null>(null)
  const pendingFocusTargetRef = useRef<'detail' | { key: string } | null>(null)

  const selectedGroup =
    selectedKey !== null ? (groups.find((item) => item.key === selectedKey) ?? null) : null

  useEffect(() => {
    if (selectedKey !== null && !selectedGroup) {
      setSelectedKey(null)
    }
  }, [selectedKey, selectedGroup])

  useEffect(() => {
    const target = pendingFocusTargetRef.current
    if (!target) return
    if (target === 'detail' && selectedGroup) {
      pendingFocusTargetRef.current = null
      backButtonRef.current?.focus()
    } else if (typeof target === 'object' && !selectedGroup) {
      pendingFocusTargetRef.current = null
      cardRefs.current.get(target.key)?.focus()
    }
  }, [selectedGroup])

  const handleOpenGroup = (key: string) => {
    pendingFocusTargetRef.current = 'detail'
    setSelectedKey(key)
  }

  const handleBackToCards = useCallback(() => {
    if (selectedKey) {
      pendingFocusTargetRef.current = { key: selectedKey }
    }
    setSelectedKey(null)
  }, [selectedKey])

  useEffect(() => {
    if (!selectedGroup) return
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('.dialog-backdrop, dialog[open]')) return
      event.preventDefault()
      handleBackToCards()
    }
    window.addEventListener('keydown', handleWindowKeyDown)
    return () => window.removeEventListener('keydown', handleWindowKeyDown)
  }, [selectedGroup, handleBackToCards])

  const handleCopyId = async (id: string) => {
    const ok = await copyPlainText(id)
    if (ok) {
      setCopiedId(id)
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current))
      }, 1600)
    }
  }

  const buildGroupReconnectTargets = (group: PeerGroup): ReconnectLegTarget[] => {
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
    if (
      group.receiveLeg &&
      (!group.receiveLeg.tunnel || group.receiveLeg.tunnel.status === 'failed')
    ) {
      targets.push({
        name: group.receiveLeg.name,
        direction: 'receive',
        relay: group.relay,
        localPort: null,
      })
    }
    return targets
  }

  if (selectedGroup) {
    // Case 1: T3-managed link without active STCP tunnel/profile (e.g. legacy direct link or UI fixture)
    if (selectedGroup.mode === 't3-only' && selectedGroup.standaloneLink) {
      const device = selectedGroup.standaloneLink
      const lastConnected = formatLastConnected(device.lastConnected)
      const remoteT3Version = formatT3Version(device.t3Version)
      const isIdCopied = copiedId === device.id
      const reachPill =
        device.reachable === true
          ? { cls: 'pill-ok', label: strings.connections.reachableTrue, note: 'Responded to latest T3 check.' }
          : device.reachable === false
            ? { cls: 'pill-err', label: strings.connections.reachableFalse, note: 'Did not respond to latest T3 check.' }
            : { cls: 'pill-neutral', label: strings.connections.reachableUnknown, note: 'Live reachability was not reported by T3.' }

      return (
        <div className="device-details" role="region" aria-labelledby={detailHeadingId}>
          <div className="device-details-nav">
            <button
              ref={backButtonRef}
              type="button"
              className="btn btn-ghost btn-sm device-back-btn"
              onClick={handleBackToCards}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>All connections</span>
            </button>
          </div>

          <div className="device-details-hero">
            <div className="device-details-identity">
              <div className="device-details-icon" aria-hidden="true">
                <Server size={17} />
              </div>
              <div className="device-details-title-group">
                <h3 id={detailHeadingId} className="device-details-title selectable">
                  {device.name}
                </h3>
                <span className="device-details-subtitle">
                  Outbound T3 Link · Managed in T3 Code
                </span>
              </div>
            </div>

            <div className="device-details-actions">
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
                onClick={() => onRequestUnlink(device)}
              >
                <Link2Off size={12} aria-hidden="true" />
                <span>{strings.connections.unlinkButton}</span>
              </button>
            </div>
          </div>

          {device.expired ? (
            <div role="status" className="inline-alert inline-alert-warn">
              <span>{strings.connections.expiredHint}</span>
            </div>
          ) : null}

          <div className="device-status-grid">
            <div className="device-status-box">
              <span className="device-status-label">Link authorization</span>
              <span className={`pill ${device.expired ? 'pill-warn' : 'pill-ok'}`}>
                {device.expired ? 'Expired' : 'Linked'}
              </span>
              <p className="device-status-note">
                {device.expired
                  ? 'Session expired in T3 Code.'
                  : `Saved in T3 Code (${formatAccessScopeLabel(device.access)}).`}
              </p>
            </div>

            <div className="device-status-box">
              <span className="device-status-label">Reachability</span>
              <span className={`pill ${reachPill.cls}`}>{reachPill.label}</span>
              <p className="device-status-note">{reachPill.note}</p>
            </div>

            <div className="device-status-box">
              <span className="device-status-label">STCP tunnel</span>
              <span className="pill pill-neutral">None linked</span>
              <p className="device-status-note">
                Managed directly by T3 Code. Does not indicate a verified WorkCody STCP tunnel.
              </p>
            </div>
          </div>

          <dl className="device-facts">
            <div className="device-fact-item">
              <dt className="device-fact-term">Access</dt>
              <dd className={`device-fact-value ${device.access ? '' : 'muted'}`}>
                {formatAccessScopeLabel(device.access)}
              </dd>
            </div>

            <div className="device-fact-item">
              <dt className="device-fact-term">T3 version</dt>
              <dd className={`device-fact-value ${remoteT3Version ? 'mono selectable' : 'muted'}`}>
                {remoteT3Version ?? 'Not reported'}
              </dd>
            </div>

            <div className="device-fact-item">
              <dt className="device-fact-term">Last connected</dt>
              <dd className="device-fact-value">
                {lastConnected ? (
                  <time
                    dateTime={lastConnected.iso}
                    title={lastConnected.iso}
                    className="selectable"
                  >
                    {lastConnected.formatted}
                  </time>
                ) : (
                  'Not reported'
                )}
              </dd>
            </div>

            <div className="device-fact-item">
              <dt className="device-fact-term">Tunnel ID</dt>
              <dd className="device-fact-value muted">
                {device.tunnelName ? (
                  <code className="meta-code selectable">{device.tunnelName}</code>
                ) : (
                  'None recorded'
                )}
              </dd>
            </div>

            <div className="device-fact-item device-fact-item-wide">
              <dt className="device-fact-term">Environment ID</dt>
              <dd className="device-fact-value">
                <code className="meta-code device-id-code selectable">{device.id}</code>
                <button
                  type="button"
                  className="btn-inline-copy"
                  onClick={() => void handleCopyId(device.id)}
                  aria-label={`${strings.connections.copyId} ${device.name}`}
                >
                  {isIdCopied ? (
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
              </dd>
            </div>
          </dl>
        </div>
      )
    }

    // Case 2: Collaborating STCP Device Group (Send, Receive, or Two-way)
    const relayGuest = resolveGuestState(snapshot, elapsedSec, selectedGroup.relay)
    const reconnectTargets = buildGroupReconnectTargets(selectedGroup)
    const sendLeg = selectedGroup.sendLeg
    const receiveLeg = selectedGroup.receiveLeg
    const sendVerification = sendLeg?.tunnel ? (verifications[sendLeg.tunnel.id] ?? null) : null
    const lastConnected = formatLastConnected(sendLeg?.linkedEnv?.lastConnected)

    return (
      <div className="device-details" role="region" aria-labelledby={detailHeadingId}>
        <div className="device-details-nav">
          <button
            ref={backButtonRef}
            type="button"
            className="btn btn-ghost btn-sm device-back-btn"
            onClick={handleBackToCards}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>All connections</span>
          </button>
        </div>

        <div className="device-details-hero">
          <div className="device-details-identity">
            <div className="device-details-icon" aria-hidden="true">
              <Server size={17} />
            </div>
            <div className="device-details-title-group">
              <h3 id={detailHeadingId} className="device-details-title selectable">
                {selectedGroup.displayName}
              </h3>
              <span className="device-details-subtitle">
                {selectedGroup.relayName} · {modeBadgeText(selectedGroup.mode)}
                {selectedGroup.shortId ? ` · Group ${selectedGroup.shortId}` : ''}
              </span>
            </div>
          </div>

          <div className="device-details-actions">
            {reconnectTargets.length > 0 ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() =>
                  onProfile({
                    mode: 'reconnect',
                    targets: reconnectTargets,
                    displayName: selectedGroup.displayName,
                  })
                }
              >
                <Plug size={12} aria-hidden="true" />
                <span>Reconnect</span>
              </button>
            ) : null}

            {selectedGroup.profiles.length > 0 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                aria-label={`Edit ${selectedGroup.displayName}`}
                onClick={() =>
                  onProfile({
                    mode: 'edit',
                    profiles: selectedGroup.profiles,
                    displayName: selectedGroup.displayName,
                  })
                }
              >
                <Pencil size={12} aria-hidden="true" />
                <span>Edit Remark</span>
              </button>
            ) : selectedGroup.activeTunnels.length === 1 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  onProfile({
                    mode: 'save',
                    profile: {
                      name: selectedGroup.activeTunnels[0].name,
                      direction: selectedGroup.activeTunnels[0].direction,
                      label: selectedGroup.displayName,
                      relay: selectedGroup.relay ?? undefined,
                    },
                  })
                }
              >
                <Bookmark size={12} aria-hidden="true" />
                <span>Save Shortcut</span>
              </button>
            ) : null}

            {selectedGroup.activeTunnels.length > 1 ? (
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                onClick={() =>
                  onRequestStopTunnels(
                    selectedGroup.activeTunnels,
                    `${selectedGroup.displayName} (both directions)`,
                  )
                }
              >
                <Square size={11} aria-hidden="true" />
                <span>Stop All Tunnels</span>
              </button>
            ) : null}

            {selectedGroup.profiles.length > 0 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Forget ${selectedGroup.displayName}`}
                onClick={() =>
                  onProfile({
                    mode: 'forget',
                    profiles: selectedGroup.profiles,
                    displayName: selectedGroup.displayName,
                  })
                }
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Forget Shortcut</span>
              </button>
            ) : null}
          </div>
        </div>

        <div className="device-status-grid">
          <div className="device-status-box">
            <span className="device-status-label">Relay authorization</span>
            <span className={`pill ${relayGuest.pillClass}`}>{relayGuest.badgeLabel}</span>
            <p className="device-status-note">
              {selectedGroup.relayName}
              {!selectedGroup.isSelectedRelay ? ' (not currently selected)' : ''}
            </p>
          </div>

          <div className="device-status-box">
            <span className="device-status-label">Send Tasks (A → B)</span>
            {sendLeg ? (
              <>
                <span className={`pill ${sendLeg.tunnelSummary?.pillClass ?? 'pill-neutral'}`}>
                  {sendLeg.tunnelSummary?.label ?? 'Stopped'}
                </span>
                <p className="device-status-note">
                  {sendLeg.reachabilityState === 'verified'
                    ? 'Peer T3 verified'
                    : sendLeg.reachabilityState === 'unreachable'
                      ? 'Peer T3 unreachable'
                      : 'Peer T3 unverified'}
                  {sendLeg.linkState === 'valid'
                    ? ' · T3 Linked'
                    : sendLeg.linkState === 'expired'
                      ? ' · Link expired'
                      : ''}
                </p>
              </>
            ) : (
              <>
                <span className="pill pill-neutral">Not configured</span>
                <p className="device-status-note">Receive-only invitation.</p>
              </>
            )}
          </div>

          <div className="device-status-box">
            <span className="device-status-label">Receive Tasks (B → A)</span>
            {receiveLeg ? (
              <>
                <span className={`pill ${receiveLeg.tunnelSummary?.pillClass ?? 'pill-neutral'}`}>
                  {receiveLeg.tunnelSummary?.label ?? 'Stopped'}
                </span>
                <p className="device-status-note">{receiveLeg.inboundPermissionLabel}</p>
              </>
            ) : (
              <>
                <span className="pill pill-neutral">Not configured</span>
                <p className="device-status-note">Send-only invitation.</p>
              </>
            )}
          </div>
        </div>

        {sendLeg ? (
          <section className="direction-leg-card" aria-label="Send Tasks direction">
            <div className="direction-leg-header">
              <div className="entity-title-line">
                <ArrowUpRight size={15} aria-hidden="true" className="callout-icon" />
                <strong>Send Tasks · This device → Teammate</strong>
                <code className="meta-code selectable">{sendLeg.name}</code>
                {sendLeg.localPort !== null ? (
                  <span className="meta-caption mono">127.0.0.1:{sendLeg.localPort}</span>
                ) : null}
              </div>

              <div className="entity-actions">
                {(!sendLeg.tunnel || sendLeg.tunnel.status === 'failed') && selectedGroup.relay ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onProfile({
                        mode: 'reconnect',
                        targets: [
                          {
                            name: sendLeg.name,
                            direction: 'send',
                            relay: selectedGroup.relay!,
                            localPort: sendLeg.localPort,
                          },
                        ],
                        displayName: `${selectedGroup.displayName} (Send Tasks)`,
                      })
                    }
                  >
                    <Plug size={12} aria-hidden="true" />
                    <span>{sendLeg.tunnel?.status === 'failed' ? 'Retry Send' : 'Reconnect Send'}</span>
                  </button>
                ) : null}

                {sendLeg.tunnel ? (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() =>
                      onRequestStopTunnels([sendLeg.tunnel!], `Send tunnel ${sendLeg.name}`)
                    }
                  >
                    <Square size={11} aria-hidden="true" />
                    <span>Stop Send</span>
                  </button>
                ) : null}

                {sendLeg.linkedEnv ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onRequestUnlink(sendLeg.linkedEnv!)}
                  >
                    <Link2Off size={12} aria-hidden="true" />
                    <span>{strings.connections.unlinkButton}</span>
                  </button>
                ) : null}
              </div>
            </div>

            {sendLeg.tunnelSummary?.isFailed ? (
              <p className="tunnel-failed-hint">{sendLeg.tunnelSummary.detail}</p>
            ) : null}

            {lastConnected ? (
              <div className="field-hint">
                Last T3 check:{' '}
                <time dateTime={lastConnected.iso} title={lastConnected.iso}>
                  {lastConnected.formatted}
                </time>
              </div>
            ) : null}

            <SendTunnelPairingCard
              tunnel={sendLeg.tunnel}
              tunnelName={sendLeg.name}
              snapshot={snapshot}
              verification={sendVerification}
              onVerifyTunnel={onVerifyTunnel}
              onLink={onLink}
              onOpenT3={onOpenT3}
              openingT3={openingT3}
              onRequestUnlink={onRequestUnlink}
            />
          </section>
        ) : null}

        {receiveLeg ? (
          <section className="direction-leg-card" aria-label="Receive Tasks direction">
            <div className="direction-leg-header">
              <div className="entity-title-line">
                <ArrowDownLeft size={15} aria-hidden="true" className="callout-icon" />
                <strong>Receive Tasks · Teammate → This device</strong>
                <code className="meta-code selectable">{receiveLeg.name}</code>
                <span className="pill pill-neutral">{receiveLeg.inboundPermissionLabel}</span>
              </div>

              <div className="entity-actions">
                {(!receiveLeg.tunnel || receiveLeg.tunnel.status === 'failed') &&
                selectedGroup.relay ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onProfile({
                        mode: 'reconnect',
                        targets: [
                          {
                            name: receiveLeg.name,
                            direction: 'receive',
                            relay: selectedGroup.relay!,
                            localPort: null,
                          },
                        ],
                        displayName: `${selectedGroup.displayName} (Receive Tasks)`,
                      })
                    }
                  >
                    <Plug size={12} aria-hidden="true" />
                    <span>
                      {receiveLeg.tunnel?.status === 'failed'
                        ? 'Retry Receive'
                        : 'Reconnect Receive'}
                    </span>
                  </button>
                ) : null}

                {selectedGroup.relay ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onProfile({
                        mode: 'regenerate',
                        tunnelName: receiveLeg.name,
                        relay: selectedGroup.relay!,
                        displayName: selectedGroup.displayName,
                        activeTunnelId: receiveLeg.tunnel?.id ?? null,
                        otherDirectionActive: Boolean(sendLeg?.tunnel),
                      })
                    }
                  >
                    <KeyRound size={12} aria-hidden="true" />
                    <span>Regenerate Invitation…</span>
                  </button>
                ) : null}

                {receiveLeg.tunnel ? (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    onClick={() =>
                      onRequestStopTunnels(
                        [receiveLeg.tunnel!],
                        `Receive tunnel ${receiveLeg.name}`,
                      )
                    }
                  >
                    <Square size={11} aria-hidden="true" />
                    <span>Stop Receive</span>
                  </button>
                ) : null}
              </div>
            </div>

            {!receiveLeg.serviceReady ? (
              <div role="status" className="inline-alert inline-alert-warn">
                <span>{strings.newLink.receiveNotReadyText}</span>
                <div className="inline-alert-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onRefresh}
                    disabled={refreshing}
                  >
                    <RefreshCw size={12} className={refreshing ? 'spin' : ''} aria-hidden="true" />
                    <span>{strings.newLink.recheckButton}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onOpenT3}
                    disabled={openingT3}
                  >
                    <span>{strings.toolbar.openT3}</span>
                  </button>
                </div>
              </div>
            ) : null}

            {receiveLeg.tunnelSummary?.isFailed ? (
              <p className="tunnel-failed-hint">{receiveLeg.tunnelSummary.detail}</p>
            ) : null}

            <ReceivePairingGuideCard
              tunnel={receiveLeg.tunnel}
              tunnelName={receiveLeg.name}
              serviceReady={receiveLeg.serviceReady}
              servicePort={receiveLeg.servicePort}
              openingT3={openingT3}
              onOpenT3={onOpenT3}
            />
          </section>
        ) : null}
      </div>
    )
  }

  return (
    <ul className="device-cards-grid" role="list" aria-label="Collaborating devices">
      {groups.map((group) => {
        const sendLeg = group.sendLeg
        const receiveLeg = group.receiveLeg
        const standalone = group.standaloneLink
        const hasError =
          Boolean(sendLeg?.tunnelSummary?.isFailed) ||
          Boolean(receiveLeg?.tunnelSummary?.isFailed) ||
          standalone?.reachable === false
        const hasWarn =
          Boolean(sendLeg?.linkState === 'expired') ||
          Boolean(standalone?.expired) ||
          group.needsReconnect

        let iconModifier = ''
        if (hasError) iconModifier = 'device-card-icon-err'
        else if (hasWarn) iconModifier = 'device-card-icon-warn'

        const subtitle = `${group.relayName} · ${modeBadgeText(group.mode)}`

        return (
          <li key={group.key} className="device-card-cell">
            <button
              ref={(node) => {
                if (node) cardRefs.current.set(group.key, node)
                else cardRefs.current.delete(group.key)
              }}
              type="button"
              className="device-card-button"
              onClick={() => handleOpenGroup(group.key)}
            >
              <div className="device-card-head">
                <span className={`device-card-icon ${iconModifier}`} aria-hidden="true">
                  <Server size={15} />
                </span>
                <span className="device-card-headings">
                  <span className="device-card-title">{group.displayName}</span>
                  <span className="device-card-meta">{subtitle}</span>
                </span>
                <ChevronRight size={15} className="device-card-chevron" aria-hidden="true" />
              </div>

              <div className="device-card-pills">
                {standalone ? (
                  <>
                    <span
                      className={`pill device-card-pill ${
                        standalone.expired ? 'pill-warn' : 'pill-ok'
                      }`}
                    >
                      {standalone.expired ? 'Expired' : 'Linked'}
                    </span>
                    <span
                      className={`pill device-card-pill ${
                        standalone.reachable === true
                          ? 'pill-ok'
                          : standalone.reachable === false
                            ? 'pill-err'
                            : 'pill-neutral'
                      }`}
                    >
                      {standalone.reachable === true
                        ? strings.connections.reachableTrue
                        : standalone.reachable === false
                          ? strings.connections.reachableFalse
                          : strings.connections.reachableUnknown}
                    </span>
                  </>
                ) : null}

                {sendLeg ? (
                  <>
                    <span
                      className={`pill device-card-pill ${
                        sendLeg.tunnelSummary?.pillClass ?? 'pill-neutral'
                      }`}
                    >
                      Send · {sendLeg.tunnelSummary?.label ?? 'Stopped'}
                    </span>
                    {sendLeg.linkState === 'valid' ? (
                      <span className="pill device-card-pill pill-ok">T3 Linked</span>
                    ) : sendLeg.linkState === 'expired' ? (
                      <span className="pill device-card-pill pill-warn">Link expired</span>
                    ) : sendLeg.reachabilityState === 'verified' ? (
                      <span className="pill device-card-pill pill-accent">Ready to pair</span>
                    ) : null}
                  </>
                ) : null}

                {receiveLeg ? (
                  <span
                    className={`pill device-card-pill ${
                      receiveLeg.tunnelSummary?.pillClass ?? 'pill-neutral'
                    }`}
                  >
                    Receive · {receiveLeg.tunnelSummary?.label ?? 'Stopped'}
                  </span>
                ) : null}
              </div>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
