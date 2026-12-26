import type { Direction, LinkedEnvironment, Profile, Relay, Snapshot, Tunnel } from '../bridge.ts'

export type TransportMethod = 'direct' | 'stcp'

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

export type ReconnectBlockedReason =
  | 'switch-with-active-tunnels'
  | 't3-service-not-ready'
  | 'frpc-unavailable'

export type ProfileLinkState = 'valid' | 'expired' | 'none' | 'unverified-relay'

export interface ProfileReconnectState {
  profile: Profile
  isSelectedRelay: boolean
  isOfficialRelay: boolean
  relayDisplay: string
  activeTunnel: Tunnel | null
  hasDirectionConflict: boolean
  tunnelSummary: TunnelStatusSummary | null
  visitorUrl: string | null
  linkedEnv: LinkedEnvironment | null
  linkState: ProfileLinkState
  credentialState: Snapshot['credential']
  blockedReason: ReconnectBlockedReason | null
  blockedMessage: string | null
  guidance: string
}

export type SendLinkResolution =
  | {
      kind: 'skip-pairing'
      link: LinkedEnvironment
      tunnelName: string | null
      tunnelStatus: Tunnel['status'] | 'stopped'
      visitorUrl: string | null
    }
  | {
      kind: 'expired-link'
      link: LinkedEnvironment
      tunnelName: string | null
      tunnelStatus: Tunnel['status'] | 'stopped'
      visitorUrl: string | null
    }
  | {
      kind: 'pair-needed'
      tunnelName: string | null
      activeValidLinks: readonly LinkedEnvironment[]
    }

export type FailureCategory =
  | 'already-linked'
  | 'credential'
  | 'tls'
  | 'port-busy'
  | 't3-service'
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

export function sameRelay(a: Relay | null | undefined, b: Relay | null | undefined): boolean {
  return Boolean(a && b && a.host === b.host && a.port === b.port)
}

export function isOfficialRelay(
  relay: Relay | null | undefined,
  officialRelay: Relay | null | undefined,
): boolean {
  return sameRelay(relay, officialRelay)
}

export function formatRelayDisplay(
  relay: Relay,
  officialRelay: Relay,
  legacyRelay?: Relay | null,
): string {
  const hostPort = `${relay.host}:${relay.port}`
  if (isOfficialRelay(relay, officialRelay)) {
    return `Hong Kong (${hostPort})`
  }
  if (legacyRelay && sameRelay(relay, legacyRelay)) {
    return `Legacy Hong Kong (${hostPort})`
  }
  return hostPort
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

export function buildLoopbackVisitorUrl(localPort: number): string {
  return `http://127.0.0.1:${localPort}`
}

export function extractLoopbackPort(rawUrl: string): number | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return null
  }
  try {
    const parsed = new URL(trimmed)
    // FRPC binds only 127.0.0.1. A different loopback host may be an unrelated service.
    if (
      parsed.protocol !== 'http:' ||
      parsed.hostname !== '127.0.0.1' ||
      !parsed.port ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      return null
    }
    const port = Number(parsed.port)
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null
  } catch {
    return null
  }
}

export function resolveRelayCredentialState(
  snapshot: Pick<
    Snapshot,
    'platform' | 'relay' | 'officialRelay' | 'hkTokenPresent' | 'credential'
  >,
  targetRelay: Relay | null = snapshot.relay,
): Snapshot['credential'] {
  if (!targetRelay) {
    return 'unchecked'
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

export function formatCredentialMissingNotice(
  platform: Snapshot['platform'],
  official: boolean,
): string {
  if (platform === 'linux') {
    return official
      ? 'Local relay credential is missing. Run workcody --setup-hk in a terminal before starting an STCP tunnel, or choose Direct.'
      : 'No local relay credential was detected for this relay. Verify relay authentication or choose Direct.'
  }
  return official
    ? 'Relay access credential is missing in macOS Keychain for Hong Kong. Use an authorized device or choose Direct—never ask a teammate for their relay token.'
    : 'Relay access credential is missing in macOS Keychain for this relay, or this custom relay uses no token.'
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
          ? `Visitor listening at ${buildLoopbackVisitorUrl(tunnel.localPort)}`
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
        `Restoring relay connection on 127.0.0.1:${tunnel.localPort} automatically—avoid starting a duplicate tunnel.`,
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
        'Tunnel stopped after an error. Verify relay access, tunnel name, local port, and shared secret, then stop and retry.',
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

export function matchProfileState(profile: Profile, snapshot: Snapshot): ProfileReconnectState {
  const selected = sameRelay(profile.relay, snapshot.relay)
  const official = isOfficialRelay(profile.relay, snapshot.officialRelay)
  const relayDisplay = formatRelayDisplay(
    profile.relay,
    snapshot.officialRelay,
    snapshot.legacyRelay,
  )
  const activeTunnel = selected
    ? (snapshot.tunnels.find((t) => t.name === profile.name) ?? null)
    : null
  const hasDirectionConflict = Boolean(activeTunnel && activeTunnel.direction !== profile.direction)
  const tunnelSummary = activeTunnel ? describeTunnelStatus(activeTunnel) : null

  const visitorPort =
    profile.direction === 'send'
      ? activeTunnel && activeTunnel.direction === 'send'
        ? activeTunnel.localPort
        : profile.localPort
      : null
  const visitorUrl = visitorPort !== null ? buildLoopbackVisitorUrl(visitorPort) : null

  let linkedEnv: LinkedEnvironment | null = null
  let linkState: ProfileLinkState = 'none'
  if (profile.direction === 'send') {
    if (!selected) {
      linkState = 'unverified-relay'
    } else {
      linkedEnv =
        snapshot.links.find((l) => l.method === 'stcp' && l.tunnelName === profile.name) ?? null
      if (linkedEnv) {
        linkState = linkedEnv.expired ? 'expired' : 'valid'
      }
    }
  }

  const credentialState = resolveRelayCredentialState(snapshot, profile.relay)

  let blockedReason: ReconnectBlockedReason | null = null
  let blockedMessage: string | null = null
  if (!snapshot.frpcAvailable) {
    blockedReason = 'frpc-unavailable'
    blockedMessage =
      'Tunnel client (frpc) is unavailable on this device. Reinstall WorkCody or use a Direct connection.'
  } else if (!selected && snapshot.tunnels.length > 0) {
    blockedReason = 'switch-with-active-tunnels'
    blockedMessage =
      'Reconnecting switches your selected relay. Stop active tunnels first so existing sessions are not interrupted.'
  } else if (profile.direction === 'receive' && !snapshot.serviceReady) {
    blockedReason = 't3-service-not-ready'
    blockedMessage =
      'Start T3 Code on this device first so WorkCody can verify its local loopback port before opening a receive tunnel.'
  }

  let guidance: string
  if (hasDirectionConflict) {
    guidance = `Tunnel name "${profile.name}" is currently active in the opposite direction. Stop it before reconnecting.`
  } else if (tunnelSummary?.isFailed) {
    guidance = tunnelSummary.detail
  } else if (tunnelSummary?.isReconnecting) {
    guidance = tunnelSummary.detail
  } else if (tunnelSummary?.isRunning) {
    if (profile.direction === 'send') {
      if (linkState === 'valid' && linkedEnv) {
        guidance = `Linked to "${linkedEnv.name}" (${formatAccessScopeLabel(linkedEnv.access)}). Skip pairing and check reachability in T3 Code.`
      } else if (linkState === 'expired' && linkedEnv) {
        guidance = `Tunnel is running, but T3 session for "${linkedEnv.name}" expired — unlink and pair with a new one-time code.`
      } else {
        guidance = 'Visitor tunnel is running. Complete one-time T3 pairing to finish linking.'
      }
    } else {
      guidance =
        'Receive tunnel is running. Already-linked teammates can delegate without a new pairing code.'
    }
  } else if (profile.direction === 'send') {
    if (linkState === 'valid' && linkedEnv) {
      guidance = `T3 link to "${linkedEnv.name}" is still valid — reconnect this tunnel to restore ${visitorUrl ?? 'loopback'} and skip pairing.`
    } else if (linkState === 'expired' && linkedEnv) {
      guidance = `T3 session for "${linkedEnv.name}" expired — reconnect this tunnel first, then pair again with a new code.`
    } else if (linkState === 'unverified-relay') {
      guidance = `Switches to ${relayDisplay}${visitorUrl ? ' and restores ' + visitorUrl : ''}. Check the T3 link after switching.`
    } else {
      guidance = `Starts visitor tunnel${visitorUrl ? ' on ' + visitorUrl : ''} with the original STCP secret. Pair separately if needed.`
    }
  } else {
    guidance =
      'Restores inbound STCP forwarding with the original STCP secret. Previously linked teammates do not need a new pairing code.'
  }

  return {
    profile,
    isSelectedRelay: selected,
    isOfficialRelay: official,
    relayDisplay,
    activeTunnel,
    hasDirectionConflict,
    tunnelSummary,
    visitorUrl,
    linkedEnv,
    linkState,
    credentialState,
    blockedReason,
    blockedMessage,
    guidance,
  }
}

export function getRecommendedProfiles(
  snapshot: Snapshot,
  direction: Direction,
): ProfileReconnectState[] {
  const items = snapshot.profiles
    .filter((profile) => profile.direction === direction)
    .map((profile) => matchProfileState(profile, snapshot))

  const priority = (item: ProfileReconnectState): number => {
    const needsStart = !item.activeTunnel || item.tunnelSummary?.isFailed
    if (needsStart && item.linkState === 'valid') return 0
    if (item.tunnelSummary?.isRunning && item.linkState === 'valid') return 1
    if (needsStart && item.isSelectedRelay) return 2
    if (needsStart) return 3
    if (item.tunnelSummary?.isReconnecting || item.tunnelSummary?.isFailed) return 4
    return 5
  }

  return items.sort((a, b) => priority(a) - priority(b))
}

export function resolveSendLinkSkipState(params: {
  snapshot: Snapshot
  transport: TransportMethod
  tunnelName: string
  targetUrl: string
  matchedId?: string | null
}): SendLinkResolution {
  const { snapshot, transport, tunnelName, targetUrl } = params
  const activeValidLinks = snapshot.links.filter((link) => !link.expired)

  const typedName = transport === 'stcp' && !targetUrl.trim() ? tunnelName.trim() : ''
  const urlPort = extractLoopbackPort(targetUrl)

  let matchedTunnel: Tunnel | null = null
  let resolvedName: string | null = null

  if (typedName) {
    resolvedName = typedName
    matchedTunnel =
      snapshot.tunnels.find((t) => t.direction === 'send' && t.name === typedName) ?? null
  } else if (urlPort !== null) {
    matchedTunnel =
      snapshot.tunnels.find((t) => t.direction === 'send' && t.localPort === urlPort) ?? null
    if (matchedTunnel) {
      resolvedName = matchedTunnel.name
    } else {
      const matchedProfile = snapshot.profiles.find(
        (p) =>
          p.direction === 'send' && sameRelay(p.relay, snapshot.relay) && p.localPort === urlPort,
      )
      resolvedName = matchedProfile?.name ?? null
    }
  }

  const exact = params.matchedId && snapshot.links.find((link) => link.id === params.matchedId)
  if (!typedName && exact) {
    if (exact.method === 'stcp') {
      resolvedName = exact.tunnelName
    } else {
      return {
        kind: exact.expired ? 'expired-link' : 'skip-pairing',
        link: exact,
        tunnelName: null,
        tunnelStatus: 'stopped',
        visitorUrl: null,
      }
    }
  }

  if (resolvedName) {
    const candidates = snapshot.links.filter(
      (l) => l.method === 'stcp' && l.tunnelName === resolvedName,
    )
    const matchedLink = candidates.length === 1 ? candidates[0] : null
    if (matchedLink) {
      const matchedProfile = snapshot.profiles.find(
        (p) =>
          p.direction === 'send' && sameRelay(p.relay, snapshot.relay) && p.name === resolvedName,
      )
      const port = matchedTunnel?.localPort ?? matchedProfile?.localPort ?? urlPort
      const visitorUrl = port !== null ? buildLoopbackVisitorUrl(port) : null
      const tunnelStatus: Tunnel['status'] | 'stopped' = matchedTunnel?.status ?? 'stopped'

      if (!matchedLink.expired) {
        return {
          kind: 'skip-pairing',
          link: matchedLink,
          tunnelName: resolvedName,
          tunnelStatus,
          visitorUrl,
        }
      }
      return {
        kind: 'expired-link',
        link: matchedLink,
        tunnelName: resolvedName,
        tunnelStatus,
        visitorUrl,
      }
    }
  }

  return {
    kind: 'pair-needed',
    tunnelName: resolvedName,
    activeValidLinks,
  }
}

export function getCredentialGuide(
  platform: Snapshot['platform'],
  credentialState: Snapshot['credential'],
  hasRelaySelected: boolean,
): CredentialGuideItem[] {
  let statusLabel: string | undefined
  let statusTone: 'ok' | 'warn' | 'neutral' | undefined
  if (hasRelaySelected) {
    if (credentialState === 'saved') {
      statusLabel = 'Saved locally'
      statusTone = 'ok'
    } else if (credentialState === 'missing') {
      statusLabel = 'Missing locally'
      statusTone = 'warn'
    } else {
      statusLabel = 'Checked on login'
      statusTone = 'neutral'
    }
  }

  return [
    {
      id: 'relay',
      badge: '1 · Relay Access',
      title: 'Relay Access Credential',
      holder: 'Private to your device — never share with teammates',
      purpose:
        'Authenticates your local frpc client to the FRP relay server over TLS. Not used for Direct connections.',
      storageRule:
        platform === 'linux'
          ? 'Saved locally via workcody --setup-hk for Hong Kong. Never paste into STCP secret or T3 pairing fields.'
          : 'Stored per relay host:port in macOS Keychain. Never paste into STCP secret or T3 pairing fields.',
      statusLabel,
      statusTone,
    },
    {
      id: 'stcp',
      badge: '2 · STCP Secret',
      title: 'STCP Shared Tunnel Secret',
      holder: 'Shared privately between the two devices on one STCP tunnel',
      purpose:
        'Connects the sender’s local visitor port (127.0.0.1) to the receiver’s STCP proxy without opening T3 publicly.',
      storageRule:
        '16–256 printable ASCII chars. Held in memory once to start frpc, never saved to disk, and grants zero T3 permissions.',
    },
    {
      id: 'pairing',
      badge: '3 · T3 Pairing Code',
      title: 'One-Time T3 Pairing Code',
      holder: 'Generated in T3 Code (or t3 pair) by the receiving teammate',
      purpose:
        'Authorizes one directional T3 Link (Supervised recommended by default, or Read-only).',
      storageRule:
        'Single-use and cleared after linking. Active T3 links persist across tunnel restarts—skip pairing when reconnecting.',
    },
  ]
}

export function classifyStepFailure(
  stage: 'tunnel' | 'pairing',
  rawMessage: string,
  platform: Snapshot['platform'],
): StepFailureDiagnosis {
  const message = rawMessage.trim() || 'The operation could not be completed.'
  const lower = message.toLowerCase()

  if (stage === 'pairing' && lower.includes('already linked')) {
    return {
      category: 'already-linked',
      message,
      hint: 'T3 Code already has a saved link for this machine. Skip pairing and open T3 Code directly, or review Connections.',
      retryLabel: 'Retry T3 Pairing',
      suggestOpenT3: true,
    }
  }

  if (lower.includes('certificate') || lower.includes('x509') || lower.includes('tls')) {
    return {
      category: 'tls',
      message,
      hint: 'Check the relay domain and trusted TLS certificate before retrying.',
      retryLabel: stage === 'tunnel' ? 'Retry Tunnel Step' : 'Retry T3 Pairing',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('keychain') ||
    lower.includes('credential') ||
    lower.includes('rejected authentication') ||
    lower.includes('login rejected') ||
    lower.includes('login to the server failed') ||
    lower.includes('token')
  ) {
    return {
      category: 'credential',
      message,
      hint:
        platform === 'linux'
          ? 'Check your local relay credential (run workcody --setup-hk or workcody --check-hk in a terminal) or switch to Direct, then retry this step.'
          : 'Check your personal relay credential in macOS Keychain (never use a teammate’s relay token) or switch to Direct, then retry this step.',
      retryLabel: 'Retry Tunnel Step',
      suggestOpenT3: false,
    }
  }

  if (
    lower.includes('is busy') ||
    lower.includes('addrinuse') ||
    lower.includes('bind the saved local port') ||
    lower.includes('no free local port') ||
    lower.includes('distinct name')
  ) {
    return {
      category: 'port-busy',
      message,
      hint: 'Close the conflicting local listener or stop the duplicate tunnel so the saved loopback port can be reused, then retry this step.',
      retryLabel: 'Retry Tunnel Step',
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
      hint: 'Open T3 Code on this device, click Recheck to confirm the local loopback port, and retry from this step.',
      retryLabel: stage === 'tunnel' ? 'Retry Tunnel Step' : 'Retry T3 Pairing',
      suggestOpenT3: true,
    }
  }

  if (stage === 'pairing') {
    if (lower.includes('refused') || lower.includes('unreachable') || lower.includes('timed out')) {
      return {
        category: 'unreachable',
        message,
        hint: 'Confirm your teammate’s T3 service and tunnel are running (your local tunnel stays open), then retry this pairing step.',
        retryLabel: 'Retry T3 Pairing',
        suggestOpenT3: false,
      }
    }
    return {
      category: 'pairing-code',
      message,
      hint: 'Check the T3 base URL and ask your teammate for a fresh one-time pairing code (t3 pair). Any running STCP tunnel stays open—retry only this step.',
      retryLabel: 'Retry T3 Pairing',
      suggestOpenT3: false,
    }
  }

  return {
    category: 'generic',
    message,
    hint: 'Review the relay, tunnel name, and shared STCP secret above, then retry directly from this step.',
    retryLabel: 'Retry Tunnel Step',
    suggestOpenT3: false,
  }
}

export function buildWizardSteps(params: {
  direction: Direction
  transport: TransportMethod
  twoWayMode: boolean
  serviceReady: boolean
  sendTunnels: readonly Tunnel[]
  receiveTunnels: readonly Tunnel[]
  targetUrl: string
  sendTunnelError: string | null
  receiveTunnelError: string | null
  linkError: string | null
  sendLinkResolution: SendLinkResolution
  manualPairOverride: boolean
}): WizardStepItem[] {
  const {
    direction,
    transport,
    twoWayMode,
    serviceReady,
    sendTunnels,
    receiveTunnels,
    targetUrl,
    sendTunnelError,
    receiveTunnelError,
    linkError,
    sendLinkResolution,
    manualPairOverride,
  } = params

  const step1: WizardStepItem = {
    id: 'direction',
    number: 1,
    title: 'Direction',
    detail:
      direction === 'send'
        ? twoWayMode
          ? 'Outbound leg (A → B)'
          : 'Send (This → Peer)'
        : twoWayMode
          ? 'Inbound leg (B → A)'
          : 'Receive (Peer → This)',
    status: 'done',
  }

  const step2: WizardStepItem = {
    id: 'method',
    number: 2,
    title: 'Method',
    detail: transport === 'direct' ? 'Direct URL' : 'Private STCP',
    status: 'done',
  }

  if (direction === 'send') {
    const skippingPairing = sendLinkResolution.kind === 'skip-pairing' && !manualPairOverride

    if (transport === 'direct') {
      return [
        step1,
        step2,
        {
          id: 'pair',
          number: 3,
          title: 'Scope & Pair',
          detail: skippingPairing
            ? `Linked (${sendLinkResolution.link.name})`
            : linkError
              ? 'Retry pairing'
              : 'Supervised default',
          status: skippingPairing ? 'skipped' : linkError ? 'error' : 'active',
        },
      ]
    }

    const urlPort = extractLoopbackPort(targetUrl)
    const selectedSendTunnel =
      urlPort !== null
        ? (sendTunnels.find((t) => t.localPort === urlPort) ?? null)
        : sendTunnels.find((t) => t.name === sendLinkResolution.tunnelName)
    const hasRunningVisitor =
      selectedSendTunnel?.status === 'running' ||
      (sendLinkResolution.kind === 'skip-pairing' && sendLinkResolution.tunnelStatus === 'running')
    const hasFailedVisitor = Boolean(sendTunnelError || selectedSendTunnel?.status === 'failed')

    const tunnelStatus: WizardStepStatus = sendTunnelError
      ? 'error'
      : hasRunningVisitor
        ? 'done'
        : hasFailedVisitor
          ? 'error'
          : 'active'

    const pairStatus: WizardStepStatus = skippingPairing
      ? 'skipped'
      : linkError
        ? 'error'
        : hasRunningVisitor
          ? 'active'
          : 'pending'

    return [
      step1,
      step2,
      {
        id: 'visitor-tunnel',
        number: 3,
        title: 'Visitor Tunnel',
        detail: sendTunnelError
          ? 'Retry tunnel'
          : hasRunningVisitor
            ? 'Visitor ready'
            : 'Reconnect or start',
        status: tunnelStatus,
      },
      {
        id: 'pair',
        number: 4,
        title: 'Scope & Pair',
        detail: skippingPairing
          ? 'Valid link — skipped'
          : linkError
            ? 'Retry pairing'
            : 'Supervised default',
        status: pairStatus,
      },
    ]
  }

  // Receive flow: Direction -> Method -> Local T3 (& STCP Tunnel) -> Inbound Scope & Code
  const runningReceive = receiveTunnels.some((t) => t.status === 'running')
  const failedReceive = Boolean(
    receiveTunnelError || receiveTunnels.some((t) => t.status === 'failed'),
  )

  if (transport === 'direct') {
    return [
      step1,
      step2,
      {
        id: 'local-t3',
        number: 3,
        title: 'Local T3',
        detail: serviceReady ? 'Listening' : 'Start T3 Code',
        status: serviceReady ? 'done' : 'active',
      },
      {
        id: 'inbound-pair',
        number: 4,
        title: 'Scope & Code',
        detail: 'Supervised default',
        status: serviceReady ? 'active' : 'pending',
      },
    ]
  }

  const step3Ready = serviceReady && runningReceive
  const step3Status: WizardStepStatus = failedReceive ? 'error' : step3Ready ? 'done' : 'active'

  return [
    step1,
    step2,
    {
      id: 'receive-tunnel',
      number: 3,
      title: 'T3 & Tunnel',
      detail: failedReceive
        ? 'Retry tunnel'
        : step3Ready
          ? 'Forwarding active'
          : !serviceReady
            ? 'Start T3 first'
            : 'Reconnect or start',
      status: step3Status,
    },
    {
      id: 'inbound-pair',
      number: 4,
      title: 'Scope & Code',
      detail: runningReceive ? 'Code if new peer' : 'Supervised default',
      status: step3Ready ? 'active' : 'pending',
    },
  ]
}
