import type {
  CollaborationMode,
  Direction,
  GuestAccess,
  LinkedEnvironment,
  Profile,
  Relay,
  Snapshot,
  Tunnel,
  VerifiedTunnel,
} from '../bridge.ts'
import {
  parseStructuredTunnelName,
  type ParsedInvitation,
} from '../invitation.ts'
import type { CustomRelay } from '../preferences.ts'

export type WizardEntryMode = 'create' | 'join'

export type WizardStepStatus = 'done' | 'active' | 'skipped' | 'error' | 'pending'

export interface WizardStepItem {
  id: string
  number: number
  title: string
  detail: string
  status: WizardStepStatus
}

export interface CredentialGuideItem {
  id: 'relay' | 'stcp' | 'pairing'
  badge: string
  title: string
  holder: string
  purpose: string
  storageRule: string
  statusLabel?: string
  statusTone?: 'ok' | 'warn' | 'neutral'
}

export interface TunnelStatusSummary {
  status: Tunnel['status']
  label: string
  pillClass: 'pill-ok' | 'pill-warn' | 'pill-err'
  detail: string
  isActive: boolean
  isRunning: boolean
  isReconnecting: boolean
  isFailed: boolean
}

export type GuestUiStatus =
  | 'not-official'
  | 'unclaimed'
  | 'restoring'
  | 'active'
  | 'expired-renewable'
  | 'expired-final'
  | 'revoked'
  | 'banned'

export type GuestReminderLevel = '5m' | '30m' | null

export interface ResolvedGuestState {
  kind: GuestUiStatus
  guest: GuestAccess | null
  guestError: string | null
  remainingSeconds: number
  renewalsLeft: number
  expiresAt: number | null
  canConnect: boolean
  canClaim: boolean
  canRenew: boolean
  canRefresh: boolean
  reminderLevel: GuestReminderLevel
  badgeLabel: string
  pillClass: 'pill-ok' | 'pill-warn' | 'pill-err' | 'pill-neutral'
  headline: string
  detail: string
}

export type ReconnectBlockedReason =
  | 'switch-with-active-tunnels'
  | 't3-service-not-ready'
  | 'frpc-unavailable'
  | 'guest-unavailable'

export type FailureCategory =
  | 'already-linked'
  | 'guest-expired'
  | 'guest-banned'
  | 'credential'
  | 'tls'
  | 'name-conflict'
  | 'secret-mismatch'
  | 'port-busy'
  | 't3-service'
  | 'target-changed'
  | 'pairing-code'
  | 'unreachable'
  | 'generic'

export interface StepFailureDiagnosis {
  category: FailureCategory
  message: string
  hint: string
  retryLabel: string
  suggestOpenT3: boolean
}

export type VerificationRecord =
  | { status: 'checking' }
  | { status: 'verified'; target: VerifiedTunnel; checkedAt: number }
  | { status: 'failed'; error: string; checkedAt: number }

export interface PeerSendLeg {
  name: string
  slot: 'a' | 'b' | null
  profile: Profile | null
  tunnel: Tunnel | null
  tunnelSummary: TunnelStatusSummary | null
  localPort: number | null
  verification: VerificationRecord | null
  linkedEnv: LinkedEnvironment | null
  linkState: 'valid' | 'expired' | 'none' | 'unverified-relay'
  reachabilityState: 'verified' | 'checking' | 'unreachable' | 'unverified' | 'stopped'
}

export interface PeerReceiveLeg {
  name: string
  slot: 'a' | 'b' | null
  profile: Profile | null
  tunnel: Tunnel | null
  tunnelSummary: TunnelStatusSummary | null
  serviceReady: boolean
  servicePort: number | null
  inboundPermissionLabel: string
}

export interface PeerGroup {
  key: string
  groupId: string | null
  shortId: string | null
  displayName: string
  hasCustomRemark: boolean
  relay: Relay | null
  relayName: string
  relayEndpoint: string | null
  isSelectedRelay: boolean
  isOfficialRelay: boolean
  mode: 'two-way' | 'send' | 'receive' | 't3-only'
  sendLeg: PeerSendLeg | null
  receiveLeg: PeerReceiveLeg | null
  standaloneLink: LinkedEnvironment | null
  isLegacyDirectLink: boolean
  profiles: Profile[]
  activeTunnels: Tunnel[]
  needsReconnect: boolean
}

export function sameRelay(a: Relay | null | undefined, b: Relay | null | undefined): boolean {
  return Boolean(a && b && a.host === b.host && a.port === b.port)
}

export function isOfficialRelay(
  relay: Relay | null | undefined,
  officialRelay: Relay | null | undefined,
): boolean {
  return sameRelay(relay, officialRelay)
}

export function isLegacyRelay(
  relay: Relay | null | undefined,
  legacyRelay: Relay | null | undefined,
): boolean {
  return Boolean(legacyRelay && sameRelay(relay, legacyRelay))
}

export function collectMyServers(
  snapshot: Pick<Snapshot, 'relay' | 'officialRelay' | 'legacyRelay' | 'profiles'>,
  savedCustomRelays: readonly CustomRelay[] = [],
): CustomRelay[] {
  const result: CustomRelay[] = []
  const seen = new Set<string>()

  const pushIfCustom = (relay: Relay | null | undefined, preferredName?: string) => {
    if (!relay) return
    if (isOfficialRelay(relay, snapshot.officialRelay)) return
    if (isLegacyRelay(relay, snapshot.legacyRelay)) return
    const key = `${relay.host}:${relay.port}`
    if (seen.has(key)) return
    seen.add(key)
    result.push({
      name: preferredName?.trim() || relay.host,
      host: relay.host,
      port: relay.port,
    })
  }

  for (const entry of savedCustomRelays) {
    pushIfCustom({ host: entry.host, port: entry.port }, entry.name)
  }
  pushIfCustom(snapshot.relay)
  for (const profile of snapshot.profiles) {
    pushIfCustom(profile.relay)
  }
  return result
}

export function formatRelayName(
  relay: Relay | null | undefined,
  officialRelay: Relay,
  legacyRelay?: Relay | null,
  customRelays: readonly CustomRelay[] = [],
): string {
  if (!relay) {
    return 'Not selected'
  }
  if (isOfficialRelay(relay, officialRelay)) {
    return 'Hong Kong'
  }
  if (isLegacyRelay(relay, legacyRelay)) {
    return 'Legacy Hong Kong'
  }
  const custom = customRelays.find((c) => c.host === relay.host && c.port === relay.port)
  return custom?.name || relay.host
}

export function formatRelayDisplay(
  relay: Relay,
  officialRelay: Relay,
  legacyRelay?: Relay | null,
  customRelays: readonly CustomRelay[] = [],
): string {
  const hostPort = `${relay.host}:${relay.port}`
  const friendly = formatRelayName(relay, officialRelay, legacyRelay, customRelays)
  if (friendly === relay.host) {
    return hostPort
  }
  return `${friendly} (${hostPort})`
}

export function formatAccessScopeLabel(access: string | null | undefined): string {
  const clean = typeof access === 'string' ? access.trim() : ''
  if (clean === 'approval-required') {
    return 'Supervised'
  }
  if (clean === 'read-only') {
    return 'Read-only'
  }
  return clean || 'Access unknown'
}

export function formatRemainingDuration(rawSeconds: number): string {
  const seconds = Math.max(0, Math.floor(rawSeconds))
  if (seconds <= 0) {
    return '0m'
  }
  if (seconds < 60) {
    return '< 1m'
  }
  const totalMinutes = Math.floor(seconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) {
    return `${minutes}m`
  }
  if (minutes === 0) {
    return `${hours}h`
  }
  return `${hours}h ${minutes}m`
}

export function resolveGuestState(
  snapshot: Pick<
    Snapshot,
    'relay' | 'officialRelay' | 'credential' | 'guest' | 'guestError'
  >,
  elapsedSinceSnapshotSec = 0,
  forRelay: Relay | null = snapshot.relay,
): ResolvedGuestState {
  const guest = snapshot.guest ?? null
  const guestError = snapshot.guestError ?? null

  if (!isOfficialRelay(forRelay, snapshot.officialRelay)) {
    return {
      kind: 'not-official',
      guest: null,
      guestError: null,
      remainingSeconds: 0,
      renewalsLeft: 0,
      expiresAt: null,
      canConnect: Boolean(forRelay),
      canClaim: false,
      canRenew: false,
      canRefresh: false,
      reminderLevel: null,
      badgeLabel: 'Custom server',
      pillClass: 'pill-neutral',
      headline: 'Self-hosted STCP server',
      detail: 'Follows this server owner’s access rules independently of Hong Kong Guest Access.',
    }
  }

  if (!guest) {
    const hasSavedCredential = sameRelay(snapshot.relay, forRelay) && snapshot.credential === 'saved'
    if (hasSavedCredential) {
      return {
        kind: 'restoring',
        guest: null,
        guestError,
        remainingSeconds: 0,
        renewalsLeft: 0,
        expiresAt: null,
        canConnect: false,
        canClaim: false,
        canRenew: false,
        canRefresh: true,
        reminderLevel: null,
        badgeLabel: guestError ? 'Status check needed' : 'Restoring…',
        pillClass: guestError ? 'pill-warn' : 'pill-neutral',
        headline: guestError
          ? 'Could not refresh Hong Kong Guest status'
          : 'Restoring Hong Kong Guest Access…',
        detail:
          guestError ??
          'Checking current expiration and remaining renewals with the Hong Kong authorization service.',
      }
    }
    return {
      kind: 'unclaimed',
      guest: null,
      guestError,
      remainingSeconds: 0,
      renewalsLeft: 3,
      expiresAt: null,
      canConnect: false,
      canClaim: true,
      canRenew: false,
      canRefresh: Boolean(guestError),
      reminderLevel: null,
      badgeLabel: '6h Guest available',
      pillClass: 'pill-neutral',
      headline: 'Continue as Guest to use Hong Kong',
      detail:
        '6 hours on first claim, plus up to 3 manual renewals (+6 hours each, 24 hours total). Timer starts only when you click Continue as Guest.',
    }
  }

  // Banned ALWAYS takes priority over remainingSeconds and renewalsLeft.
  if (guest.status === 'banned') {
    return {
      kind: 'banned',
      guest,
      guestError,
      remainingSeconds: 0,
      renewalsLeft: 0,
      expiresAt: guest.expiresAt,
      canConnect: false,
      canClaim: false,
      canRenew: false,
      canRefresh: true,
      reminderLevel: null,
      badgeLabel: 'Restricted',
      pillClass: 'pill-err',
      headline: 'Official Relay Restricted',
      detail:
        'Official Hong Kong access is restricted for this identity. Select or add a self-hosted server in My Servers.',
    }
  }

  if (guest.status === 'revoked') {
    return {
      kind: 'revoked',
      guest,
      guestError,
      remainingSeconds: 0,
      renewalsLeft: 0,
      expiresAt: guest.expiresAt,
      canConnect: false,
      canClaim: false,
      canRenew: false,
      canRefresh: true,
      reminderLevel: null,
      badgeLabel: 'Revoked',
      pillClass: 'pill-err',
      headline: 'Guest Access Revoked',
      detail:
        'This official relay credential was revoked. Refresh status or switch to a server in My Servers.',
    }
  }

  const liveRemaining = Math.max(
    0,
    Math.floor(guest.remainingSeconds) - Math.max(0, Math.floor(elapsedSinceSnapshotSec)),
  )
  const renewalsLeft = Math.max(0, Math.floor(guest.renewalsLeft))
  const effectivelyExpired = guest.status === 'expired' || liveRemaining <= 0

  if (effectivelyExpired) {
    if (renewalsLeft > 0) {
      return {
        kind: 'expired-renewable',
        guest,
        guestError,
        remainingSeconds: 0,
        renewalsLeft,
        expiresAt: guest.expiresAt,
        canConnect: false,
        canClaim: false,
        canRenew: true,
        canRefresh: true,
        reminderLevel: null,
        badgeLabel: `Expired · ${renewalsLeft} left`,
        pillClass: 'pill-warn',
        headline: 'Guest Session Expired — Renewal Available',
        detail: `${renewalsLeft} manual ${
          renewalsLeft === 1 ? 'renewal' : 'renewals'
        } remaining (+6 hours). Renew access, then reconnect your saved tunnels.`,
      }
    }
    return {
      kind: 'expired-final',
      guest,
      guestError,
      remainingSeconds: 0,
      renewalsLeft: 0,
      expiresAt: guest.expiresAt,
      canConnect: false,
      canClaim: false,
      canRenew: false,
      canRefresh: true,
      reminderLevel: null,
      badgeLabel: 'Guest Access Expired',
      pillClass: 'pill-err',
      headline: 'Guest Access Expired',
      detail:
        'All 24 hours of official Hong Kong guest access have been used. Choose or add a custom STCP server in My Servers.',
    }
  }

  const reminderLevel: GuestReminderLevel =
    liveRemaining <= 300 ? '5m' : liveRemaining <= 1800 ? '30m' : null
  const remainingLabel = formatRemainingDuration(liveRemaining)

  return {
    kind: 'active',
    guest,
    guestError,
    remainingSeconds: liveRemaining,
    renewalsLeft,
    expiresAt: guest.expiresAt,
    canConnect: true,
    canClaim: false,
    canRenew: renewalsLeft > 0,
    canRefresh: true,
    reminderLevel,
    badgeLabel: `${remainingLabel} left`,
    pillClass: reminderLevel ? 'pill-warn' : 'pill-ok',
    headline: `Guest Access Active · ${remainingLabel} left`,
    detail:
      renewalsLeft > 0
        ? `${renewalsLeft} manual ${
            renewalsLeft === 1 ? 'renewal' : 'renewals'
          } left (+6h each without disconnecting active tunnels).`
        : 'All 3 renewals used. Current session stays active until expiration.',
  }
}

export function resolveRelayCredentialState(
  snapshot: Pick<
    Snapshot,
    'platform' | 'relay' | 'officialRelay' | 'hkTokenPresent' | 'credential' | 'guest'
  >,
  targetRelay: Relay | null = snapshot.relay,
): Snapshot['credential'] {
  if (!targetRelay) {
    return 'unchecked'
  }
  if (isOfficialRelay(targetRelay, snapshot.officialRelay) && snapshot.guest) {
    if (snapshot.guest.status === 'active') return 'saved'
    return snapshot.credential ?? 'missing'
  }
  if (sameRelay(targetRelay, snapshot.relay) && snapshot.credential) {
    return snapshot.credential
  }
  if (
    isOfficialRelay(targetRelay, snapshot.officialRelay) &&
    snapshot.platform === 'linux' &&
    typeof snapshot.hkTokenPresent === 'boolean'
  ) {
    return snapshot.hkTokenPresent ? 'saved' : 'missing'
  }
  return 'unchecked'
}

export function describeTunnelStatus(tunnel: Tunnel): TunnelStatusSummary {
  const cleanError =
    typeof tunnel.error === 'string' && tunnel.error.trim() ? tunnel.error.trim() : null
  if (tunnel.status === 'running') {
    return {
      status: 'running',
      label: 'Running',
      pillClass: 'pill-ok',
      detail:
        tunnel.direction === 'send'
          ? `Local STCP visitor listening on 127.0.0.1:${tunnel.localPort}`
          : `Forwarding verified local T3 (127.0.0.1:${tunnel.localPort})`,
      isActive: true,
      isRunning: true,
      isReconnecting: false,
      isFailed: false,
    }
  }
  if (tunnel.status === 'reconnecting') {
    return {
      status: 'reconnecting',
      label: 'Reconnecting',
      pillClass: 'pill-warn',
      detail:
        cleanError ??
        `Restoring relay session on 127.0.0.1:${tunnel.localPort} automatically—avoid starting a duplicate tunnel.`,
      isActive: true,
      isRunning: false,
      isReconnecting: true,
      isFailed: false,
    }
  }
  if (tunnel.status === 'failed') {
    return {
      status: 'failed',
      label: 'Failed',
      pillClass: 'pill-err',
      detail:
        cleanError ??
        'Tunnel stopped after an error. Check relay authorization, tunnel ID, local port, and shared secret, then retry.',
      isActive: true,
      isRunning: false,
      isReconnecting: false,
      isFailed: true,
    }
  }
  return {
    status: 'starting',
    label: 'Starting…',
    pillClass: 'pill-warn',
    detail: 'Establishing TLS control connection and starting STCP session…',
    isActive: true,
    isRunning: false,
    isReconnecting: false,
    isFailed: false,
  }
}

export function buildPeerGroups(
  snapshot: Snapshot,
  customRelays: readonly CustomRelay[] = [],
  verifications: Readonly<Record<string, VerificationRecord>> = {},
): PeerGroup[] {
  interface MutableGroup {
    key: string
    groupId: string | null
    relay: Relay
    sendName: string | null
    sendSlot: 'a' | 'b' | null
    sendProfile: Profile | null
    sendTunnel: Tunnel | null
    receiveName: string | null
    receiveSlot: 'a' | 'b' | null
    receiveProfile: Profile | null
    receiveTunnel: Tunnel | null
    profiles: Profile[]
    activeTunnels: Tunnel[]
  }

  const map = new Map<string, MutableGroup>()

  const makeKey = (relay: Relay, direction: Direction, name: string) => {
    const structured = parseStructuredTunnelName(name)
    if (structured) {
      return {
        key: `group:${relay.host}:${relay.port}:${structured.groupId}`,
        groupId: structured.groupId,
        slot: structured.slot,
      }
    }
    return {
      key: `legacy:${relay.host}:${relay.port}:${direction}:${name}`,
      groupId: null,
      slot: null,
    }
  }

  const ensureGroup = (key: string, groupId: string | null, relay: Relay): MutableGroup => {
    let entry = map.get(key)
    if (!entry) {
      entry = {
        key,
        groupId,
        relay,
        sendName: null,
        sendSlot: null,
        sendProfile: null,
        sendTunnel: null,
        receiveName: null,
        receiveSlot: null,
        receiveProfile: null,
        receiveTunnel: null,
        profiles: [],
        activeTunnels: [],
      }
      map.set(key, entry)
    }
    return entry
  }

  for (const profile of snapshot.profiles) {
    const info = makeKey(profile.relay, profile.direction, profile.name)
    const group = ensureGroup(info.key, info.groupId, profile.relay)
    group.profiles.push(profile)
    if (profile.direction === 'send') {
      group.sendName = profile.name
      group.sendSlot = info.slot
      group.sendProfile = profile
    } else {
      group.receiveName = profile.name
      group.receiveSlot = info.slot
      group.receiveProfile = profile
    }
  }

  if (snapshot.relay) {
    for (const tunnel of snapshot.tunnels) {
      const info = makeKey(snapshot.relay, tunnel.direction, tunnel.name)
      const group = ensureGroup(info.key, info.groupId, snapshot.relay)
      group.activeTunnels.push(tunnel)
      if (tunnel.direction === 'send') {
        group.sendName = tunnel.name
        group.sendSlot = info.slot
        group.sendTunnel = tunnel
      } else {
        group.receiveName = tunnel.name
        group.receiveSlot = info.slot
        group.receiveTunnel = tunnel
      }
    }
  }

  const claimedLinkIds = new Set<string>()
  const groups: PeerGroup[] = []

  for (const entry of map.values()) {
    const selected = sameRelay(entry.relay, snapshot.relay)
    const official = isOfficialRelay(entry.relay, snapshot.officialRelay)
    const relayName = formatRelayName(
      entry.relay,
      snapshot.officialRelay,
      snapshot.legacyRelay,
      customRelays,
    )
    const relayEndpoint = `${entry.relay.host}:${entry.relay.port}`

    let sendLeg: PeerSendLeg | null = null
    if (entry.sendName) {
      const tunnel = entry.sendTunnel
      const tunnelSummary = tunnel ? describeTunnelStatus(tunnel) : null
      const verification = tunnel ? (verifications[tunnel.id] ?? null) : null
      const localPort = tunnel?.localPort ?? entry.sendProfile?.localPort ?? null

      let linkedEnv: LinkedEnvironment | null = null
      let linkState: PeerSendLeg['linkState'] = 'none'

      if (!selected) {
        linkState = 'unverified-relay'
      } else {
        if (verification?.status === 'verified') {
          linkedEnv =
            snapshot.links.find((l) => l.id === verification.target.environmentId) ?? null
          if (verification.target.access !== null) {
            linkState = 'valid'
          } else if (linkedEnv?.expired) {
            linkState = 'expired'
          }
        }
        if (!linkedEnv) {
          const byTunnel = snapshot.links.filter(
            (l) => l.method === 'stcp' && l.tunnelName === entry.sendName,
          )
          if (byTunnel.length === 1) {
            linkedEnv = byTunnel[0]
            if (linkState === 'none' && linkedEnv.expired) linkState = 'expired'
          }
        }
        if (linkedEnv) {
          claimedLinkIds.add(linkedEnv.id)
        }
      }

      // Never report peer ready merely because frpc is running or local port is listening.
      let reachabilityState: PeerSendLeg['reachabilityState'] = 'stopped'
      if (tunnel?.status === 'running') {
        if (verification?.status === 'verified') {
          reachabilityState = 'verified'
        } else if (verification?.status === 'checking') {
          reachabilityState = 'checking'
        } else if (verification?.status === 'failed') {
          reachabilityState = 'unreachable'
        } else {
          reachabilityState = 'unverified'
        }
      } else if (tunnel) {
        reachabilityState = tunnel.status === 'failed' ? 'unreachable' : 'unverified'
      }

      sendLeg = {
        name: entry.sendName,
        slot: entry.sendSlot,
        profile: entry.sendProfile,
        tunnel,
        tunnelSummary,
        localPort,
        verification,
        linkedEnv,
        linkState,
        reachabilityState,
      }
    }

    let receiveLeg: PeerReceiveLeg | null = null
    if (entry.receiveName) {
      receiveLeg = {
        name: entry.receiveName,
        slot: entry.receiveSlot,
        profile: entry.receiveProfile,
        tunnel: entry.receiveTunnel,
        tunnelSummary: entry.receiveTunnel ? describeTunnelStatus(entry.receiveTunnel) : null,
        serviceReady: snapshot.serviceReady,
        servicePort: snapshot.servicePort,
        inboundPermissionLabel: 'Unverified · Managed in T3 Code',
      }
    }

    const shortId = entry.groupId ? entry.groupId.slice(0, 8) : null
    const rawRemark =
      entry.sendProfile?.label?.trim() || entry.receiveProfile?.label?.trim() || ''
    const isDefaultAutoRemark =
      !rawRemark ||
      rawRemark === entry.sendName ||
      rawRemark === entry.receiveName ||
      (shortId !== null && rawRemark === `Peer ${shortId}`)
    const verifiedPeerLabel =
      sendLeg?.verification?.status === 'verified'
        ? sendLeg.verification.target.label.trim()
        : ''
    const linkedPeerLabel = sendLeg?.linkedEnv?.name?.trim() || ''

    const displayName = !isDefaultAutoRemark
      ? rawRemark
      : verifiedPeerLabel ||
        linkedPeerLabel ||
        rawRemark ||
        (shortId ? `Peer ${shortId}` : (entry.sendName ?? entry.receiveName ?? 'Connection'))

    const mode: PeerGroup['mode'] =
      sendLeg && receiveLeg ? 'two-way' : sendLeg ? 'send' : 'receive'

    const sendNeedsReconnect = Boolean(
      sendLeg?.profile && (!sendLeg.tunnel || sendLeg.tunnel.status === 'failed'),
    )
    const receiveNeedsReconnect = Boolean(
      receiveLeg?.profile && (!receiveLeg.tunnel || receiveLeg.tunnel.status === 'failed'),
    )

    groups.push({
      key: entry.key,
      groupId: entry.groupId,
      shortId,
      displayName,
      hasCustomRemark: !isDefaultAutoRemark,
      relay: entry.relay,
      relayName,
      relayEndpoint,
      isSelectedRelay: selected,
      isOfficialRelay: official,
      mode,
      sendLeg,
      receiveLeg,
      standaloneLink: null,
      isLegacyDirectLink: false,
      profiles: entry.profiles,
      activeTunnels: entry.activeTunnels,
      needsReconnect: sendNeedsReconnect || receiveNeedsReconnect,
    })
  }

  // Preserve T3 links without active profiles/tunnels (including v0.1.4 T3-managed direct links).
  for (const link of snapshot.links) {
    if (claimedLinkIds.has(link.id)) continue
    const isLegacyDirectLink = link.method === 'https' || link.method === 'loopback'
    groups.push({
      key: `t3-link:${link.id}`,
      groupId: null,
      shortId: null,
      displayName: link.name,
      hasCustomRemark: false,
      relay: null,
      relayName: isLegacyDirectLink ? 'Managed in T3 Code' : 'Unverified tunnel',
      relayEndpoint: null,
      isSelectedRelay: false,
      isOfficialRelay: false,
      mode: 't3-only',
      sendLeg: null,
      receiveLeg: null,
      standaloneLink: link,
      isLegacyDirectLink,
      profiles: [],
      activeTunnels: [],
      needsReconnect: false,
    })
  }

  return groups
}

export function getRecommendedReconnectGroups(groups: readonly PeerGroup[]): PeerGroup[] {
  const candidates = groups.filter((group) => group.needsReconnect)
  const score = (group: PeerGroup): number => {
    // A saved Link helps prioritize a reconnect. Its live status still needs verification.
    const linked = group.sendLeg?.linkedEnv
    if (linked && !linked.expired && group.isSelectedRelay) return 0
    if (linked && !linked.expired) return 1
    if (group.isSelectedRelay) return 2
    return 3
  }
  return candidates.sort((a, b) => score(a) - score(b))
}

export function evaluateReconnectBlocking(
  targetRelay: Relay,
  needsReceiveLeg: boolean,
  snapshot: Snapshot,
  elapsedSec = 0,
): { reason: ReconnectBlockedReason; message: string } | null {
  if (!snapshot.frpcAvailable) {
    return {
      reason: 'frpc-unavailable',
      message:
        'Tunnel client (frpc) is unavailable on this device. Reinstall WorkCody with its packaged FRP helper.',
    }
  }
  if (!sameRelay(targetRelay, snapshot.relay) && snapshot.tunnels.length > 0) {
    return {
      reason: 'switch-with-active-tunnels',
      message:
        'Reconnecting switches your selected relay server. Stop active tunnels first so running sessions are not interrupted.',
    }
  }
  if (isOfficialRelay(targetRelay, snapshot.officialRelay)) {
    const guestState = resolveGuestState(snapshot, elapsedSec, targetRelay)
    if (!guestState.canConnect) {
      return {
        reason: 'guest-unavailable',
        message:
          guestState.kind === 'unclaimed'
            ? 'Click Continue as Guest for Hong Kong before starting or reconnecting this tunnel.'
            : guestState.kind === 'expired-renewable'
              ? 'Hong Kong Guest session expired. Click Renew Access first, then reconnect.'
              : 'Hong Kong Guest Access is no longer active. Select or add a custom server in My Servers.',
      }
    }
  }
  if (needsReceiveLeg && !snapshot.serviceReady) {
    return {
      reason: 't3-service-not-ready',
      message:
        'Open T3 Code on this device first so WorkCody can verify its local loopback port before starting a Receive tunnel.',
    }
  }
  return null
}

export interface JoinInspection {
  relayMatchesCurrent: boolean
  isKnownRelay: boolean
  isOfficialRelay: boolean
  requiresStopBeforeSwitch: boolean
  directionConflictMessage: string | null
  exposesLocalT3: boolean
  needsLocalT3Start: boolean
}

export function inspectJoinInvitation(
  invitation: ParsedInvitation,
  snapshot: Snapshot,
  customRelays: readonly CustomRelay[],
): JoinInspection {
  const relayMatchesCurrent = sameRelay(invitation.relay, snapshot.relay)
  const official = isOfficialRelay(invitation.relay, snapshot.officialRelay)
  const legacy = isLegacyRelay(invitation.relay, snapshot.legacyRelay)
  const inMyServers = collectMyServers(snapshot, customRelays).some((c) =>
    sameRelay({ host: c.host, port: c.port }, invitation.relay),
  )
  const isKnownRelay = official || legacy || relayMatchesCurrent || inMyServers
  const requiresStopBeforeSwitch = !relayMatchesCurrent && snapshot.tunnels.length > 0

  let directionConflictMessage: string | null = legacy
    ? 'The legacy Hong Kong endpoint is retired. Ask for an invitation on the current relay.'
    : null
  const savedLegs = [
    ...snapshot.profiles.filter((profile) => sameRelay(profile.relay, invitation.relay)),
    ...(relayMatchesCurrent ? snapshot.tunnels : []),
  ]
  for (const leg of invitation.legs) {
    if (savedLegs.some((saved) =>
      parseStructuredTunnelName(saved.name)?.groupId === invitation.groupId &&
      saved.direction === leg.localDirection && saved.name !== leg.name
    )) {
      directionConflictMessage = 'This invitation conflicts with a saved direction. Verify the invitation with the other device.'
      break
    }
    const oppositeProfile = snapshot.profiles.find(
      (p) =>
        sameRelay(p.relay, invitation.relay) &&
        p.name === leg.name &&
        p.direction === leg.creatorDirection,
    )
    const oppositeTunnel =
      relayMatchesCurrent &&
      snapshot.tunnels.find(
        (t) => t.name === leg.name && t.direction === leg.creatorDirection,
      )
    if (oppositeProfile || oppositeTunnel) {
      directionConflictMessage = `Direction conflict on "${leg.name}": this invitation was created on this device for the opposite direction. Use Reconnect on your saved connection instead of Join Connection.`
      break
    }
  }

  const exposesLocalT3 = invitation.legs.some((leg) => leg.localDirection === 'receive')
  const needsLocalT3Start = exposesLocalT3 && (!snapshot.serviceReady || snapshot.servicePort === null)

  return {
    relayMatchesCurrent,
    isKnownRelay,
    isOfficialRelay: official,
    requiresStopBeforeSwitch,
    directionConflictMessage,
    exposesLocalT3,
    needsLocalT3Start,
  }
}

export function didVerifiedTargetChange(
  previous: VerifiedTunnel | null,
  next: VerifiedTunnel | null,
): boolean {
  if (!previous || !next) {
    return false
  }
  return previous.environmentId !== next.environmentId
}

export function getCredentialGuide(
  platform: Snapshot['platform'],
  guestState: ResolvedGuestState,
  hasRelaySelected: boolean,
): CredentialGuideItem[] {
  let statusLabel: string | undefined
  let statusTone: 'ok' | 'warn' | 'neutral' | undefined
  if (hasRelaySelected) {
    if (guestState.kind === 'active') {
      statusLabel = guestState.badgeLabel
      statusTone = guestState.reminderLevel ? 'warn' : 'ok'
    } else if (
      guestState.kind === 'expired-renewable' ||
      guestState.kind === 'expired-final' ||
      guestState.kind === 'revoked' ||
      guestState.kind === 'banned'
    ) {
      statusLabel = guestState.badgeLabel
      statusTone = 'warn'
    } else {
      statusLabel = guestState.badgeLabel
      statusTone = 'neutral'
    }
  }

  return [
    {
      id: 'relay',
      badge: '1 · Relay Access',
      title: 'Personal Relay Authorization',
      holder: 'Independent per user — never transferred in invitations',
      purpose:
        'Authenticates your own frpc client to the chosen STCP relay server over TLS (Continue as Guest for Hong Kong, or your custom server’s rules).',
      storageRule:
        platform === 'linux'
          ? 'Managed automatically in protected local storage on Ubuntu. Never exported or shared.'
          : 'Managed automatically in macOS Keychain for this device. Never exported or shared.',
      statusLabel,
      statusTone,
    },
    {
      id: 'stcp',
      badge: '2 · Connection Invitation',
      title: 'STCP Tunnel ID & 32-Byte Secret',
      holder: 'Generated by WorkCody and shared privately with your teammate',
      purpose:
        'Connects the task sender’s local loopback visitor to the task receiver’s STCP proxy without exposing public ports.',
      storageRule:
        'Kept only in memory while active—never written to disk. Regenerate on the Receive side if leaked.',
    },
    {
      id: 'pairing',
      badge: '3 · T3 Pairing Code',
      title: 'One-Time T3 Pairing Code',
      holder: 'Generated in T3 Code (or t3 pair) by the task receiver',
      purpose:
        'Grants one directional T3 Link (Supervised recommended by default, or Read-only) over the verified tunnel.',
      storageRule:
        'Single-use and cleared immediately after linking. Valid T3 links persist across tunnel reconnects.',
    },
  ]
}

export function classifyStepFailure(
  stage: 'tunnel' | 'verify' | 'pairing' | 'guest',
  rawMessage: string,
  platform: Snapshot['platform'],
): StepFailureDiagnosis {
  const message = rawMessage.trim() || 'The operation could not be completed.'
  const lower = message.toLowerCase()

  if (lower.includes('banned') || lower.includes('restricted')) {
    return {
      category: 'guest-banned',
      message,
      hint: 'Official Hong Kong relay access is restricted for this identity. Select or add a self-hosted STCP server in My Servers.',
      retryLabel: 'Review Relay Servers',
      suggestOpenT3: false,
    }
  }

  if (lower.includes('guest') && (lower.includes('expired') || lower.includes('revoked'))) {
    return {
      category: 'guest-expired',
      message,
      hint: 'Check Hong Kong Guest Access to renew if renewals remain, or select a self-hosted server in My Servers.',
      retryLabel: 'Check Relay Access',
      suggestOpenT3: false,
    }
  }

  if (stage === 'pairing' && lower.includes('already linked')) {
    return {
      category: 'already-linked',
      message,
      hint: 'T3 Code already has a valid link for this environment. Click Verify Target to confirm and open T3 Code directly.',
      retryLabel: 'Verify Target',
      suggestOpenT3: true,
    }
  }

  if (stage === 'pairing' && (lower.includes('target') && lower.includes('chang'))) {
    return {
      category: 'target-changed',
      message,
      hint: 'The environment behind this tunnel changed. Verify the target identity again before entering a new pairing code.',
      retryLabel: 'Verify Target Again',
      suggestOpenT3: false,
    }
  }

  if (lower.includes('certificate') || lower.includes('x509') || lower.includes('tls')) {
    return {
      category: 'tls',
      message,
      hint: 'Verify the relay server hostname and trusted TLS certificate before retrying.',
      retryLabel: 'Retry Step',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('already exists') ||
    lower.includes('already registered') ||
    lower.includes('name conflict') ||
    lower.includes('owns this tunnel') ||
    lower.includes('in use') ||
    lower.includes('distinct name')
  ) {
    return {
      category: 'name-conflict',
      message,
      hint: 'This tunnel ID is already registered or active. Create a fresh invitation with a new ID, or stop the duplicate local tunnel first.',
      retryLabel: 'Retry Tunnel',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('keychain') ||
    lower.includes('credential') ||
    lower.includes('rejected authentication') ||
    lower.includes('login rejected') ||
    lower.includes('login to the server failed') ||
    lower.includes('token') ||
    lower.includes('unauthorized')
  ) {
    return {
      category: 'credential',
      message,
      hint:
        platform === 'linux'
          ? 'Verify your relay authorization (claim or renew Guest Access for Hong Kong, or check your custom server credentials), then retry.'
          : 'Verify your relay authorization (claim or renew Guest Access for Hong Kong, or check macOS Keychain for a custom server), then retry.',
      retryLabel: 'Retry Step',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('secret') ||
    lower.includes('visitor') && lower.includes('mismatch')
  ) {
    return {
      category: 'secret-mismatch',
      message,
      hint: 'The tunnel ID or shared secret did not match the Receive side. Paste the latest invitation from your teammate and retry.',
      retryLabel: 'Retry with Latest Invitation',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('is busy') ||
    lower.includes('addrinuse') ||
    lower.includes('bind the saved local port') ||
    lower.includes('no free local port')
  ) {
    return {
      category: 'port-busy',
      message,
      hint: 'Close the conflicting local listener or stop the duplicate tunnel so the reserved loopback port can bind, then retry.',
      retryLabel: 'Retry Tunnel',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('start t3 code') ||
    lower.includes('verified t3 code service') ||
    lower.includes('not listening') ||
    lower.includes('install the t3')
  ) {
    return {
      category: 't3-service',
      message,
      hint: 'Open T3 Code on this device, click Recheck to confirm the local loopback service is listening, and retry.',
      retryLabel: 'Retry Step',
      suggestOpenT3: true,
    }
  }

  if (stage === 'verify' || (stage === 'pairing' && (lower.includes('refused') || lower.includes('unreachable') || lower.includes('timed out')))) {
    return {
      category: 'unreachable',
      message,
      hint: 'Your local visitor tunnel is running, but the peer T3 service did not respond. Ask your teammate to confirm their Receive tunnel and local T3 service are active, and verify both sides used the same invitation.',
      retryLabel: 'Verify Target Again',
      suggestOpenT3: false,
    }
  }

  if (stage === 'pairing') {
    return {
      category: 'pairing-code',
      message,
      hint: 'The one-time pairing code may have expired or already been used. Ask the receiving teammate for a fresh code (`t3 pair`)—your STCP tunnel stays open.',
      retryLabel: 'Retry Pairing',
      suggestOpenT3: false,
    }
  }

  return {
    category: 'generic',
    message,
    hint: 'Review relay authorization, local T3 readiness, and the invitation details, then retry this step.',
    retryLabel: 'Retry',
    suggestOpenT3: false,
  }
}

export function buildWizardSteps(params: {
  entryMode: WizardEntryMode
  collaborationMode: CollaborationMode
  relayReady: boolean
  invitationValid: boolean
  tunnelsStarted: boolean
  tunnelError: boolean
  needsSendPairing: boolean
  sendVerified: boolean
  sendLinkSkipped: boolean
  sendLinked: boolean
  pairingError: boolean
}): WizardStepItem[] {
  const {
    entryMode,
    collaborationMode,
    relayReady,
    invitationValid,
    tunnelsStarted,
    tunnelError,
    needsSendPairing,
    sendVerified,
    sendLinkSkipped,
    sendLinked,
    pairingError,
  } = params

  if (entryMode === 'create') {
    const modeDetail =
      collaborationMode === 'two-way'
        ? 'Two-way (A ↔ B)'
        : collaborationMode === 'send'
          ? 'Send Tasks (A → B)'
          : 'Receive Tasks (B → A)'

    const step1Status: WizardStepStatus = relayReady ? 'done' : 'active'
    const step2Status: WizardStepStatus = tunnelError
      ? 'error'
      : tunnelsStarted
        ? 'done'
        : relayReady
          ? 'active'
          : 'pending'

    const step3Status: WizardStepStatus = !tunnelsStarted
      ? 'pending'
      : !needsSendPairing
        ? 'active'
        : sendLinkSkipped
          ? 'skipped'
          : pairingError
            ? 'error'
            : sendLinked
              ? 'done'
              : 'active'

    const step3Detail = !needsSendPairing
      ? 'Share t3 pair code'
      : sendLinkSkipped
        ? 'Existing T3 Link'
        : sendLinked
          ? 'Linked'
          : sendVerified
            ? 'Enter T3 code'
            : 'Verify peer & pair'

    return [
      {
        id: 'mode-relay',
        number: 1,
        title: 'Direction & Server',
        detail: relayReady ? modeDetail : 'Select & authorize relay',
        status: step1Status,
      },
      {
        id: 'create-invite',
        number: 2,
        title: 'Create & Share',
        detail: tunnelError
          ? 'Retry tunnel'
          : tunnelsStarted
            ? 'Invitation ready'
            : 'Generate STCP invite',
        status: step2Status,
      },
      {
        id: 't3-pair',
        number: 3,
        title: 'T3 Authorization',
        detail: step3Detail,
        status: step3Status,
      },
    ]
  }

  // Join Connection steps
  const step1Status: WizardStepStatus = invitationValid ? 'done' : 'active'
  const step2Status: WizardStepStatus = tunnelError
    ? 'error'
    : tunnelsStarted
      ? 'done'
      : invitationValid
        ? 'active'
        : 'pending'
  const step3Status: WizardStepStatus = !tunnelsStarted
    ? 'pending'
    : !needsSendPairing
      ? 'active'
      : sendLinkSkipped
        ? 'skipped'
        : pairingError
          ? 'error'
          : sendLinked
            ? 'done'
            : 'active'

  return [
    {
      id: 'paste-verify',
      number: 1,
      title: 'Paste & Review',
      detail: invitationValid ? 'Server & role checked' : 'Paste wc1. invitation',
      status: step1Status,
    },
    {
      id: 'confirm-join',
      number: 2,
      title: 'Authorize & Join',
      detail: tunnelError
        ? 'Retry tunnel'
        : tunnelsStarted
          ? 'Tunnel connected'
          : 'Confirm local exposure',
      status: step2Status,
    },
    {
      id: 'verify-pair',
      number: 3,
      title: 'Verify & Pair T3',
      detail: !needsSendPairing
        ? 'Share t3 pair code'
        : sendLinkSkipped
          ? 'Existing T3 Link'
          : sendLinked
            ? 'Linked'
            : sendVerified
              ? 'Enter T3 code'
              : 'Verify peer T3',
      status: step3Status,
    },
  ]
}
