import { Bookmark, Network, Pencil, Plug, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type {
  LinkedEnvironment,
  LinkInput,
  Snapshot,
  Tunnel,
  VerifiedTunnel,
} from '../bridge.ts'
import type { CustomRelay } from '../preferences.ts'
import { strings } from '../strings.ts'
import {
  buildPeerGroups,
  type VerificationRecord,
} from './connectionWizard.ts'
import { LinkedDevicesView } from './LinkedDevicesView'
import type { ProfileAction, ReconnectLegTarget } from './Profiles'

export interface ConnectionsPaneProps {
  onProfile: (action: ProfileAction) => void
  snapshot: Snapshot
  elapsedSec: number
  customRelays: readonly CustomRelay[]
  verifications: Readonly<Record<string, VerificationRecord>>
  refreshing: boolean
  openingT3: boolean
  onRefresh: () => void
  onOpenT3: () => void
  onOpenNewConnection: () => void
  onVerifyTunnel: (tunnelId: string) => Promise<VerifiedTunnel | null>
  onLink: (input: LinkInput) => Promise<void>
  onRequestUnlink: (env: LinkedEnvironment) => void
  onRequestStopTunnels: (tunnels: Tunnel[], label: string) => void
}

export function ConnectionsPane({
  snapshot,
  elapsedSec,
  customRelays,
  verifications,
  onProfile,
  refreshing,
  openingT3,
  onRefresh,
  onOpenT3,
  onOpenNewConnection,
  onVerifyTunnel,
  onLink,
  onRequestUnlink,
  onRequestStopTunnels,
}: ConnectionsPaneProps) {
  const groups = buildPeerGroups(snapshot, customRelays, verifications)
  const savedGroups = groups.filter((g) => g.profiles.length > 0)

  const buildReconnectTargets = (group: (typeof groups)[number]): ReconnectLegTarget[] => {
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

  return (
    <div className="pane-stack">
      <section className="panel" aria-labelledby="outbound-links-heading">
        <div className="panel-header">
          <div className="panel-heading-group">
            <div className="panel-title-row">
              <h2 id="outbound-links-heading" className="panel-title">
                {strings.connections.heading}
              </h2>
              <span className="count-badge">{groups.length}</span>
            </div>
            <p className="panel-subtitle">{strings.connections.description}</p>
          </div>
          {groups.length > 0 ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenNewConnection}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{strings.connections.newLinkButton}</span>
            </button>
          ) : null}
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

        {groups.length === 0 && !snapshot.linksError ? (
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

        {groups.length > 0 ? (
          <LinkedDevicesView
            groups={groups}
            snapshot={snapshot}
            elapsedSec={elapsedSec}
            verifications={verifications}
            openingT3={openingT3}
            refreshing={refreshing}
            onRefresh={onRefresh}
            onOpenT3={onOpenT3}
            onVerifyTunnel={onVerifyTunnel}
            onLink={onLink}
            onProfile={onProfile}
            onRequestUnlink={onRequestUnlink}
            onRequestStopTunnels={onRequestStopTunnels}
          />
        ) : null}
      </section>

      {savedGroups.length > 0 ? (
        <section className="panel" aria-labelledby="saved-title">
          <div className="panel-title-row">
            <Bookmark size={15} aria-hidden="true" />
            <h2 className="panel-title" id="saved-title">
              Saved Shortcuts
            </h2>
            <span className="count-badge">{savedGroups.length}</span>
          </div>
          <ul className="entity-list" role="list">
            {savedGroups.map((group) => {
              const reconnectTargets = buildReconnectTargets(group)
              return (
                <li key={group.key} className="entity-row profile-row">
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
                      {group.sendLeg?.linkState === 'valid' ? (
                        <span className="pill pill-ok">T3 Linked</span>
                      ) : null}
                    </div>
                    <span className="field-hint">
                      {group.relayName}
                      {group.shortId
                        ? ` · Group ${group.shortId}`
                        : ` · ${group.profiles[0]?.name}`}
                    </span>
                  </div>

                  <div className="profile-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Edit ${group.displayName}`}
                      title="Edit Remark"
                      onClick={() =>
                        onProfile({
                          mode: 'edit',
                          profiles: group.profiles,
                          displayName: group.displayName,
                        })
                      }
                    >
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Forget ${group.displayName}`}
                      title="Forget Shortcut"
                      onClick={() =>
                        onProfile({
                          mode: 'forget',
                          profiles: group.profiles,
                          displayName: group.displayName,
                        })
                      }
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={reconnectTargets.length === 0}
                      title={
                        reconnectTargets.length === 0
                          ? 'All saved directions are already running.'
                          : 'Reconnect saved STCP tunnel'
                      }
                      onClick={() =>
                        onProfile({
                          mode: 'reconnect',
                          targets: reconnectTargets,
                          displayName: group.displayName,
                        })
                      }
                    >
                      <Plug size={13} aria-hidden="true" />
                      <span>{reconnectTargets.length === 0 ? 'Running' : 'Reconnect'}</span>
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <div className="form-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm save-profile"
          onClick={() => onProfile({ mode: 'save', profile: { name: '', direction: 'send' } })}
        >
          <Bookmark size={13} aria-hidden="true" />
          <span>Add Legacy Shortcut…</span>
        </button>
      </div>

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
