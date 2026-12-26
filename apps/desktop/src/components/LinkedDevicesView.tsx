import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, Copy, ExternalLink, Link2Off, Server } from 'lucide-react'
import type { LinkedEnvironment, Tunnel } from '../bridge'
import { strings } from '../strings'
import { buildVisitorUrl, copyPlainText } from '../utils'
import './LinkedDevicesView.css'

export interface LinkedDevicesViewProps {
  links: readonly LinkedEnvironment[]
  tunnels: readonly Tunnel[]
  openingT3: boolean
  onOpenT3: () => void
  onRequestUnlink: (env: LinkedEnvironment) => void
}

const deviceCopy = {
  listLabel: 'Linked machines',
  backToList: 'All linked machines',
  outboundCaption: 'Outbound link · This device → Teammate',

  authHeading: 'Link authorization',
  authActive: 'Linked',
  authActiveNote: 'Outbound link is saved in T3 Code on this device.',
  authExpired: 'Expired',
  authExpiredNote: 'Session expired. Unlink and pair again with a new one-time code.',

  reachHeading: 'Reachability',
  reachTrueNote: 'Responded to the latest T3 check.',
  reachFalseNote: 'Did not respond to the latest T3 check.',
  reachUnknownNote: 'Live reachability was not reported by T3.',

  tunnelHeading: 'STCP tunnel',
  tunnelCardPrefix: 'STCP',
  tunnelStopped: 'Not running',
  tunnelStoppedNotePrefix: 'Local send tunnel',
  tunnelStoppedNoteSuffix: 'is not running.',
  tunnelUnverified: 'Unverified',
  tunnelUnverifiedNote: 'STCP tunnel name was not recorded for this link.',
  tunnelNotUsed: 'Not used',
  tunnelNotUsedHttpsNote: 'Direct HTTPS link uses no local STCP tunnel.',
  tunnelNoneLinked: 'None linked',
  tunnelLoopbackNote: 'Local loopback link has no associated STCP send tunnel.',
  tunnelUnknown: 'Not reported',
  tunnelUnknownNote: 'No STCP send tunnel is recorded for this link.',

  methodLabel: 'Connection method',
  methodHttps: 'Direct HTTPS',
  methodHttpsShort: 'HTTPS',
  methodLoopback: 'Local loopback',
  methodLoopbackShort: 'Loopback',
  methodStcp: 'Private STCP tunnel',
  methodStcpShort: 'STCP',
  methodUnknown: 'Not reported',

  accessLabel: 'Access',
  accessSupervisedShort: 'Supervised',

  lastConnectedLabel: 'Last connected',
  t3VersionLabel: 'T3 version',
  notReported: 'Not reported',
  environmentIdLabel: 'Environment ID',
} as const

function normalizeText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function formatFullAccess(access: string | null): string {
  const clean = normalizeText(access)
  if (!clean) {
    return strings.connections.accessUnspecified
  }
  if (clean === 'approval-required') {
    return strings.connections.accessSupervised
  }
  if (clean === 'read-only') {
    return strings.connections.accessReadOnly
  }
  return clean
}

function formatMethod(method: LinkedEnvironment['method']) {
  const labels = {
    https: [deviceCopy.methodHttpsShort, deviceCopy.methodHttps],
    loopback: [deviceCopy.methodLoopbackShort, deviceCopy.methodLoopback],
    stcp: [deviceCopy.methodStcpShort, deviceCopy.methodStcp],
  }
  const [shortLabel, fullLabel] = method ? labels[method] : [null, deviceCopy.methodUnknown]
  return { shortLabel, fullLabel, known: !!method }
}

interface StatusSummary {
  pillClass: 'pill-ok' | 'pill-warn' | 'pill-err' | 'pill-neutral'
  label: string
}

function resolveAuthSummary(expired: boolean): StatusSummary {
  if (expired) {
    return { pillClass: 'pill-warn', label: deviceCopy.authExpired }
  }
  return { pillClass: 'pill-ok', label: deviceCopy.authActive }
}

function resolveReachabilitySummary(reachable: boolean | null): StatusSummary & { note: string } {
  if (reachable === true) {
    return {
      pillClass: 'pill-ok',
      label: strings.connections.reachableTrue,
      note: deviceCopy.reachTrueNote,
    }
  }
  if (reachable === false) {
    return {
      pillClass: 'pill-err',
      label: strings.connections.reachableFalse,
      note: deviceCopy.reachFalseNote,
    }
  }
  return {
    pillClass: 'pill-neutral',
    label: strings.connections.reachableUnknown,
    note: deviceCopy.reachUnknownNote,
  }
}

function resolveTunnelStatus(device: LinkedEnvironment, tunnels: readonly Tunnel[]) {
  const tunnelName = normalizeText(device.tunnelName)
  if (tunnelName && device.method === 'stcp') {
    const matchedTunnel = tunnels.find((t) => t.direction === 'send' && t.name === tunnelName)
    const kind = matchedTunnel?.status ?? 'stopped'
    const [pillClass, label] = {
      running: ['pill-ok', strings.tunnels.statusRunning],
      starting: ['pill-warn', strings.tunnels.statusStarting],
      reconnecting: ['pill-warn', strings.tunnels.statusReconnecting],
      failed: ['pill-err', strings.tunnels.statusFailed],
      stopped: ['pill-warn', deviceCopy.tunnelStopped],
    }[kind]
    return {
      kind,
      label,
      pillClass,
      tunnelName,
      matchedTunnel,
      cardLabel: deviceCopy.tunnelCardPrefix + ' · ' + label,
    }
  }
  const [label, note] = {
    stcp: [deviceCopy.tunnelUnverified, deviceCopy.tunnelUnverifiedNote],
    https: [deviceCopy.tunnelNotUsed, deviceCopy.tunnelNotUsedHttpsNote],
    loopback: [deviceCopy.tunnelNoneLinked, deviceCopy.tunnelLoopbackNote],
    unknown: [deviceCopy.tunnelUnknown, deviceCopy.tunnelUnknownNote],
  }[device.method ?? 'unknown']
  return {
    kind: 'untracked',
    label,
    note,
    pillClass: 'pill-neutral',
    tunnelName: null,
    matchedTunnel: null,
    cardLabel: null,
  }
}

function formatLastConnected(
  rawIso: string | null | undefined,
): { iso: string; formatted: string } | null {
  const clean = normalizeText(rawIso)
  if (!clean) {
    return null
  }
  const date = new Date(clean)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  const formatted = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
  return { iso: clean, formatted }
}

function formatT3Version(rawVersion: string | null | undefined): string | null {
  const clean = normalizeText(rawVersion)
  if (!clean) {
    return null
  }
  return strings.readiness.versionDetected(clean)
}

export function LinkedDevicesView({
  links,
  tunnels,
  openingT3,
  onOpenT3,
  onRequestUnlink,
}: LinkedDevicesViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const detailHeadingId = useId()

  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const backButtonRef = useRef<HTMLButtonElement | null>(null)
  const pendingFocusTargetRef = useRef<'detail' | { cardId: string } | null>(null)

  const selectedDevice =
    selectedId !== null ? (links.find((item) => item.id === selectedId) ?? null) : null

  useEffect(() => {
    if (selectedId !== null && !selectedDevice) {
      setSelectedId(null)
    }
  }, [selectedId, selectedDevice])

  useEffect(() => {
    const target = pendingFocusTargetRef.current
    if (!target) {
      return
    }
    if (target === 'detail' && selectedDevice) {
      pendingFocusTargetRef.current = null
      backButtonRef.current?.focus()
    } else if (typeof target === 'object' && !selectedDevice) {
      pendingFocusTargetRef.current = null
      cardRefs.current.get(target.cardId)?.focus()
    }
  }, [selectedDevice])

  const handleOpenDevice = (id: string) => {
    pendingFocusTargetRef.current = 'detail'
    setSelectedId(id)
  }

  const handleBackToCards = useCallback(() => {
    if (selectedId) {
      pendingFocusTargetRef.current = { cardId: selectedId }
    }
    setSelectedId(null)
  }, [selectedId])

  useEffect(() => {
    if (!selectedDevice) {
      return
    }
    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return
      }
      if (document.querySelector('.dialog-backdrop, dialog[open]')) {
        return
      }
      event.preventDefault()
      handleBackToCards()
    }
    window.addEventListener('keydown', handleWindowKeyDown)
    return () => window.removeEventListener('keydown', handleWindowKeyDown)
  }, [selectedDevice, handleBackToCards])

  const handleCopyId = async (id: string) => {
    const ok = await copyPlainText(id)
    if (ok) {
      setCopiedId(id)
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current))
      }, 1600)
    }
  }

  if (selectedDevice) {
    const auth = resolveAuthSummary(selectedDevice.expired)
    const reach = resolveReachabilitySummary(selectedDevice.reachable)
    const tunnelState = resolveTunnelStatus(selectedDevice, tunnels)
    const methodInfo = formatMethod(selectedDevice.method)
    const lastConnected = formatLastConnected(selectedDevice.lastConnected)
    const remoteT3Version = formatT3Version(selectedDevice.t3Version)
    const isIdCopied = copiedId === selectedDevice.id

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
            <span>{deviceCopy.backToList}</span>
          </button>
        </div>

        <div className="device-details-hero">
          <div className="device-details-identity">
            <div className="device-details-icon" aria-hidden="true">
              <Server size={17} />
            </div>
            <div className="device-details-title-group">
              <h3 id={detailHeadingId} className="device-details-title selectable">
                {selectedDevice.name}
              </h3>
              <span className="device-details-subtitle">{deviceCopy.outboundCaption}</span>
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
              onClick={() => onRequestUnlink(selectedDevice)}
            >
              <Link2Off size={12} aria-hidden="true" />
              <span>{strings.connections.unlinkButton}</span>
            </button>
          </div>
        </div>

        {selectedDevice.expired ? (
          <div role="status" className="inline-alert inline-alert-warn">
            <span>{strings.connections.expiredHint}</span>
          </div>
        ) : null}

        <div className="device-status-grid">
          <div className="device-status-box">
            <span className="device-status-label">{deviceCopy.authHeading}</span>
            <span className={`pill ${auth.pillClass}`}>{auth.label}</span>
            <p className="device-status-note">
              {selectedDevice.expired ? deviceCopy.authExpiredNote : deviceCopy.authActiveNote}
            </p>
          </div>

          <div className="device-status-box">
            <span className="device-status-label">{deviceCopy.reachHeading}</span>
            <span className={`pill ${reach.pillClass}`}>{reach.label}</span>
            <p className="device-status-note">{reach.note}</p>
          </div>

          <div className="device-status-box">
            <span className="device-status-label">{deviceCopy.tunnelHeading}</span>
            <span className={`pill ${tunnelState.pillClass}`}>{tunnelState.label}</span>
            <p className="device-status-note">
              {tunnelState.kind === 'running' && tunnelState.matchedTunnel ? (
                <>
                  <code className="device-inline-code selectable">{tunnelState.tunnelName}</code>
                  {' · '}
                  <span className="mono selectable">
                    {buildVisitorUrl(tunnelState.matchedTunnel.localPort)}
                  </span>
                </>
              ) : null}
              {tunnelState.kind === 'starting' || tunnelState.kind === 'reconnecting' ? (
                <code className="device-inline-code selectable">{tunnelState.tunnelName}</code>
              ) : null}
              {tunnelState.kind === 'failed' ? (
                <>
                  <code className="device-inline-code selectable">{tunnelState.tunnelName}</code>
                  {' · '}
                  {tunnelState.matchedTunnel?.error ?? strings.tunnels.failedHint}
                </>
              ) : null}
              {tunnelState.kind === 'stopped' ? (
                <>
                  {deviceCopy.tunnelStoppedNotePrefix}{' '}
                  <code className="device-inline-code selectable">{tunnelState.tunnelName}</code>{' '}
                  {deviceCopy.tunnelStoppedNoteSuffix}
                </>
              ) : null}
              {tunnelState.note}
            </p>
          </div>
        </div>

        <dl className="device-facts">
          <div className="device-fact-item">
            <dt className="device-fact-term">{deviceCopy.methodLabel}</dt>
            <dd className={`device-fact-value ${methodInfo.known ? '' : 'muted'}`}>
              <span>{methodInfo.fullLabel}</span>
              {tunnelState.tunnelName ? (
                <code className="meta-code selectable">{tunnelState.tunnelName}</code>
              ) : null}
            </dd>
          </div>

          <div className="device-fact-item">
            <dt className="device-fact-term">{deviceCopy.accessLabel}</dt>
            <dd className={`device-fact-value ${selectedDevice.access ? '' : 'muted'}`}>
              {formatFullAccess(selectedDevice.access)}
            </dd>
          </div>

          <div className="device-fact-item">
            <dt className="device-fact-term">{deviceCopy.t3VersionLabel}</dt>
            <dd className={`device-fact-value ${remoteT3Version ? 'mono selectable' : 'muted'}`}>
              {remoteT3Version ?? deviceCopy.notReported}
            </dd>
          </div>

          <div className="device-fact-item">
            <dt className="device-fact-term">{deviceCopy.lastConnectedLabel}</dt>
            <dd className="device-fact-value">
              {lastConnected ? (
                <time dateTime={lastConnected.iso} title={lastConnected.iso} className="selectable">
                  {lastConnected.formatted}
                </time>
              ) : (
                deviceCopy.notReported
              )}
            </dd>
          </div>

          <div className="device-fact-item device-fact-item-wide">
            <dt className="device-fact-term">{deviceCopy.environmentIdLabel}</dt>
            <dd className="device-fact-value">
              <code className="meta-code device-id-code selectable">{selectedDevice.id}</code>
              <button
                type="button"
                className="btn-inline-copy"
                onClick={() => void handleCopyId(selectedDevice.id)}
                aria-label={`${strings.connections.copyId} ${selectedDevice.name}`}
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

  return (
    <ul className="device-cards-grid" role="list" aria-label={deviceCopy.listLabel}>
      {links.map((device) => {
        const auth = resolveAuthSummary(device.expired)
        const reach = resolveReachabilitySummary(device.reachable)
        const tunnelState = resolveTunnelStatus(device, tunnels)
        const methodInfo = formatMethod(device.method)
        const shortAccess =
          device.access === 'approval-required'
            ? deviceCopy.accessSupervisedShort
            : formatFullAccess(device.access)
        const metaSummary = methodInfo.shortLabel
          ? `${methodInfo.shortLabel} · ${shortAccess}`
          : shortAccess

        let iconModifier = ''
        if (device.expired) {
          iconModifier = 'device-card-icon-warn'
        } else if (device.reachable === false) {
          iconModifier = 'device-card-icon-err'
        }

        return (
          <li key={device.id} className="device-card-cell">
            <button
              ref={(node) => {
                if (node) {
                  cardRefs.current.set(device.id, node)
                } else {
                  cardRefs.current.delete(device.id)
                }
              }}
              type="button"
              className="device-card-button"
              onClick={() => handleOpenDevice(device.id)}
            >
              <div className="device-card-head">
                <span className={`device-card-icon ${iconModifier}`} aria-hidden="true">
                  <Server size={15} />
                </span>
                <span className="device-card-headings">
                  <span className="device-card-title">{device.name}</span>
                  <span className="device-card-meta">{metaSummary}</span>
                </span>
                <ChevronRight size={15} className="device-card-chevron" aria-hidden="true" />
              </div>

              <div className="device-card-pills">
                <span className={`pill device-card-pill ${auth.pillClass}`}>{auth.label}</span>
                <span className={`pill device-card-pill ${reach.pillClass}`}>{reach.label}</span>
                {tunnelState.cardLabel ? (
                  <span className={`pill device-card-pill ${tunnelState.pillClass}`}>
                    {tunnelState.cardLabel}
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
