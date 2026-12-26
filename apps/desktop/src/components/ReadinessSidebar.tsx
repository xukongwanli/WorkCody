import { Laptop, Settings } from 'lucide-react'
import type { GuestAction, Snapshot } from '../bridge.ts'
import type { CustomRelay } from '../preferences.ts'
import { strings } from '../strings.ts'
import { RelaySummary } from './RelaySection'

export interface ReadinessSidebarProps {
  snapshot: Snapshot
  elapsedSec: number
  customRelays: readonly CustomRelay[]
  onGuestAccess: (action: GuestAction) => Promise<void>
}

export function ReadinessSidebar({
  snapshot,
  elapsedSec,
  customRelays,
  onGuestAccess,
}: ReadinessSidebarProps) {
  const coreReady =
    snapshot.serviceReady && Boolean(snapshot.t3Version) && Boolean(snapshot.codexVersion)

  return (
    <aside className="sidebar" aria-label={strings.readiness.heading}>
      <div className="sidebar-section">
        <div className="device-card">
          <div className="device-card-top">
            <div className="device-icon-wrap" aria-hidden="true">
              <Laptop size={16} />
            </div>
            <div className="device-meta">
              <div className="device-title-row">
                <h2 className="device-name selectable">
                  {snapshot.deviceName || strings.app.localDeviceFallback}
                </h2>
              </div>
              <span className="device-subtitle">{strings.readiness.subheading}</span>
            </div>
            <span className={`pill ${coreReady ? 'pill-ok' : 'pill-warn'}`}>
              {coreReady ? strings.readiness.overallReady : strings.readiness.overallAttention}
            </span>
          </div>
        </div>

        <div className="readiness-list">
          <div className="readiness-item">
            <div className="readiness-row">
              <div className="readiness-row-main">
                <span
                  className={`status-dot ${
                    snapshot.serviceReady ? 'status-dot-ok' : 'status-dot-warn'
                  }`}
                  aria-hidden="true"
                />
                <div className="readiness-row-text">
                  <span className="readiness-label">{strings.readiness.t3ServiceLabel}</span>
                  <span
                    className={`readiness-value ${
                      snapshot.serviceReady ? 'mono selectable' : 'warn-text'
                    }`}
                  >
                    {snapshot.serviceReady
                      ? strings.readiness.t3ServiceReady(snapshot.servicePort)
                      : strings.readiness.t3ServiceNotReady}
                  </span>
                </div>
              </div>
            </div>
            {!snapshot.serviceReady ? (
              <p className="readiness-hint">
                {snapshot.platform === 'linux'
                  ? strings.readiness.linuxServiceHint
                  : strings.readiness.t3ServiceHintNotReady}
              </p>
            ) : null}
          </div>

          <div className="readiness-item">
            <div className="readiness-row">
              <div className="readiness-row-main">
                <span
                  className={`status-dot ${
                    snapshot.t3Version ? 'status-dot-ok' : 'status-dot-warn'
                  }`}
                  aria-hidden="true"
                />
                <div className="readiness-row-text">
                  <span className="readiness-label">{strings.readiness.t3CliLabel}</span>
                  <span
                    className={`readiness-value ${snapshot.t3Version ? 'mono selectable' : 'muted'}`}
                  >
                    {snapshot.t3Version
                      ? strings.readiness.versionDetected(snapshot.t3Version)
                      : strings.readiness.notDetected}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="readiness-item">
            <div className="readiness-row">
              <div className="readiness-row-main">
                <span
                  className={`status-dot ${
                    snapshot.codexVersion ? 'status-dot-ok' : 'status-dot-warn'
                  }`}
                  aria-hidden="true"
                />
                <div className="readiness-row-text">
                  <span className="readiness-label">{strings.readiness.codexLabel}</span>
                  <span
                    className={`readiness-value ${
                      snapshot.codexVersion ? 'mono selectable' : 'muted'
                    }`}
                  >
                    {snapshot.codexVersion
                      ? strings.readiness.versionDetected(snapshot.codexVersion)
                      : strings.readiness.notDetected}
                  </span>
                </div>
              </div>
            </div>
            {!snapshot.codexVersion ? (
              <p className="readiness-hint">{strings.readiness.codexMissingHint}</p>
            ) : null}
          </div>

          <div className="readiness-item">
            <div className="readiness-row">
              <div className="readiness-row-main">
                <span
                  className={`status-dot ${
                    snapshot.frpcAvailable ? 'status-dot-ok' : 'status-dot-neutral'
                  }`}
                  aria-hidden="true"
                />
                <div className="readiness-row-text">
                  <span className="readiness-label">{strings.readiness.frpcLabel}</span>
                  <span className="readiness-value muted">
                    {snapshot.frpcAvailable
                      ? strings.readiness.frpcAvailable
                      : strings.readiness.frpcUnavailable}
                  </span>
                </div>
              </div>
            </div>
            {!snapshot.frpcAvailable ? (
              <p className="readiness-hint">{strings.readiness.frpcUnavailableHint}</p>
            ) : null}
          </div>

          <div className="readiness-item">
            <RelaySummary
              snapshot={snapshot}
              elapsedSec={elapsedSec}
              customRelays={customRelays}
              onGuestAccess={onGuestAccess}
            />
          </div>
        </div>
      </div>

      <div className="sidebar-bottom">
        <div className="sidebar-footer-card">
          <h3 className="sidebar-footer-title">{strings.readiness.boundaryTitle}</h3>
          <p className="sidebar-footer-body">{strings.readiness.boundaryBody}</p>
        </div>
        <button
          type="button"
          id="settings-button"
          className="btn btn-ghost"
          onClick={() => window.dispatchEvent(new Event('workcody-settings'))}
        >
          <Settings size={15} /> Settings
        </button>
      </div>
    </aside>
  )
}
