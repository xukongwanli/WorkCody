import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPeerGroups,
  buildWizardSteps,
  classifyStepFailure,
  collectMyServers,
  describeTunnelStatus,
  didVerifiedTargetChange,
  evaluateReconnectBlocking,
  formatRelayDisplay,
  formatRelayName,
  getCredentialGuide,
  getRecommendedReconnectGroups,
  inspectJoinInvitation,
  resolveGuestState,
} from '../src/components/connectionWizard.ts'
import { createInvitation, parseInvitation } from '../src/invitation.ts'

const officialRelay = { host: 'hk.relay.workcody.app', port: 7000 }
const legacyRelay = { host: '150.109.74.164', port: 7000 }
const customRelay = { host: 'relay.team.example', port: 7443 }

function makeSnapshot(overrides = {}) {
  return {
    platform: 'macos',
    hkTokenPresent: null,
    deviceName: 'Studio Mac',
    t3Version: '0.9.0',
    codexVersion: '0.42.0',
    servicePort: 3773,
    serviceReady: true,
    links: [],
    linksError: null,
    relay: officialRelay,
    officialRelay,
    legacyRelay,
    settingsError: null,
    credential: 'saved',
    authentication: null,
    frpcAvailable: true,
    tunnels: [],
    profiles: [],
    guest: {
      status: 'active',
      expiresAt: 1800000000,
      remainingSeconds: 21600,
      renewalsLeft: 3,
    },
    guestError: null,
    ...overrides,
  }
}

test('peer grouping merges ONLY identical relay + 32-hex group ID and never merges by display label', () => {
  const group1 = '11111111111111111111111111111111'
  const group2 = '22222222222222222222222222222222'

  const snapshot = makeSnapshot({
    profiles: [
      // Same relay + same group1 -> MUST merge into one Two-way device card
      {
        id: 'p1-send',
        label: 'Ubuntu Partner',
        name: `wc-${group1}-a`,
        direction: 'send',
        relay: officialRelay,
        localPort: 41001,
      },
      {
        id: 'p1-rx',
        label: 'Ubuntu Partner',
        name: `wc-${group1}-b`,
        direction: 'receive',
        relay: officialRelay,
        localPort: null,
      },
      // Same group1 on a DIFFERENT relay -> MUST NOT merge with officialRelay!
      {
        id: 'p1-custom',
        label: 'Ubuntu Partner',
        name: `wc-${group1}-a`,
        direction: 'send',
        relay: customRelay,
        localPort: 41002,
      },
      // Duplicate display label "Ubuntu Partner" with different group2 -> MUST NOT merge!
      {
        id: 'p2-send',
        label: 'Ubuntu Partner',
        name: `wc-${group2}-a`,
        direction: 'send',
        relay: officialRelay,
        localPort: 41003,
      },
      // Legacy v0.1.4 shortcuts sharing label "Legacy Desk" -> MUST NOT merge!
      {
        id: 'p-leg-1',
        label: 'Legacy Desk',
        name: 'desk-send',
        direction: 'send',
        relay: officialRelay,
        localPort: 41004,
      },
      {
        id: 'p-leg-2',
        label: 'Legacy Desk',
        name: 'desk-rx',
        direction: 'receive',
        relay: officialRelay,
        localPort: null,
      },
    ],
    links: [
      // Existing v0.1.4 HTTPS link preserved as standalone T3-managed entry
      {
        id: 'env-https',
        name: 'Old Direct Box',
        method: 'https',
        tunnelName: null,
        lastConnected: '2026-12-26T10:00:00Z',
        t3Version: '0.9.0',
        reachable: false,
        expired: false,
        access: 'read-only',
      },
    ],
  })

  const groups = buildPeerGroups(snapshot, [{ name: 'Team Relay', ...customRelay }])
  assert.equal(groups.length, 6)

  const merged = groups.find((g) => g.groupId === group1 && g.isOfficialRelay)
  assert.ok(merged)
  assert.equal(merged.mode, 'two-way')
  assert.ok(merged.sendLeg)
  assert.ok(merged.receiveLeg)
  assert.equal(merged.receiveLeg.inboundPermissionLabel, 'Unverified · Managed in T3 Code')

  const diffRelayGroup = groups.find((g) => g.groupId === group1 && !g.isOfficialRelay)
  assert.ok(diffRelayGroup)
  assert.equal(diffRelayGroup.mode, 'send')
  assert.equal(diffRelayGroup.relayName, 'Team Relay')

  const legacyDirect = groups.find((g) => g.standaloneLink?.id === 'env-https')
  assert.ok(legacyDirect)
  assert.equal(legacyDirect.mode, 't3-only')
  assert.equal(legacyDirect.isLegacyDirectLink, true)
})

test('running visitor tunnel stays unverified until verify_tunnel confirms peer, and skips pairing when access is non-null', () => {
  const group = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  const sendName = `wc-${group}-a`
  const snapshot = makeSnapshot({
    tunnels: [
      {
        id: 'tun-send-1',
        direction: 'send',
        name: sendName,
        localPort: 45120,
        status: 'running',
        error: null,
      },
    ],
    profiles: [
      {
        id: 'prof-1',
        label: 'Peer Mac',
        name: sendName,
        direction: 'send',
        relay: officialRelay,
        localPort: 45120,
      },
    ],
  })

  // Running frpc alone must NOT report peer ready
  const beforeVerify = buildPeerGroups(snapshot, [], {})
  assert.equal(beforeVerify[0].sendLeg.reachabilityState, 'unverified')
  assert.equal(beforeVerify[0].sendLeg.linkState, 'none')

  // verify_tunnel succeeds without an existing link (access: null)
  const verifiedUnpaired = buildPeerGroups(snapshot, [], {
    'tun-send-1': {
      status: 'verified',
      target: { environmentId: 'env-peer', label: 'Alex MacBook', access: null },
      checkedAt: 1000,
    },
  })
  assert.equal(verifiedUnpaired[0].sendLeg.reachabilityState, 'verified')
  assert.equal(verifiedUnpaired[0].sendLeg.linkState, 'none')

  // verify_tunnel succeeds with matching valid link (access non-null) -> skip pairing
  const verifiedLinked = buildPeerGroups(snapshot, [], {
    'tun-send-1': {
      status: 'verified',
      target: {
        environmentId: 'env-peer',
        label: 'Alex MacBook',
        access: 'approval-required',
      },
      checkedAt: 2000,
    },
  })
  assert.equal(verifiedLinked[0].sendLeg.reachabilityState, 'verified')
  assert.equal(verifiedLinked[0].sendLeg.linkState, 'valid')

  // Target change detector triggers clearing pairing code when environmentId changes
  assert.equal(
    didVerifiedTargetChange(
      { environmentId: 'env-a', label: 'A', access: null },
      { environmentId: 'env-a', label: 'A Renamed', access: null },
    ),
    false,
  )
  assert.equal(
    didVerifiedTargetChange(
      { environmentId: 'env-a', label: 'A', access: null },
      { environmentId: 'env-b', label: 'B', access: null },
    ),
    true,
  )
})

test('Guest Access handles unclaimed, countdown reminders, renewable expiry, 24h final expiry, and banned priority', () => {
  const unclaimed = resolveGuestState(
    makeSnapshot({ guest: null, credential: 'missing' }),
    0,
  )
  assert.equal(unclaimed.kind, 'unclaimed')
  assert.equal(unclaimed.canClaim, true)
  assert.equal(unclaimed.canConnect, false)

  // Active with 30m and 5m reminder thresholds via monotonic elapsed seconds
  const activeStart = makeSnapshot({
    guest: {
      status: 'active',
      expiresAt: 1800003600,
      remainingSeconds: 2000,
      renewalsLeft: 2,
    },
  })
  assert.equal(resolveGuestState(activeStart, 0).reminderLevel, null)
  assert.equal(resolveGuestState(activeStart, 250).reminderLevel, '30m')
  assert.equal(resolveGuestState(activeStart, 1750).reminderLevel, '5m')

  // 3rd renewal used: renewalsLeft = 0, still active until expiration
  const lastWindow = resolveGuestState(
    makeSnapshot({
      guest: {
        status: 'active',
        expiresAt: 1800003600,
        remainingSeconds: 3600,
        renewalsLeft: 0,
      },
    }),
    0,
  )
  assert.equal(lastWindow.kind, 'active')
  assert.equal(lastWindow.canConnect, true)
  assert.equal(lastWindow.canRenew, false)

  // Expired with renewals left -> manual restore allowed
  const expiredRenewable = resolveGuestState(
    makeSnapshot({
      guest: {
        status: 'expired',
        expiresAt: 1800000000,
        remainingSeconds: 0,
        renewalsLeft: 1,
      },
    }),
    0,
  )
  assert.equal(expiredRenewable.kind, 'expired-renewable')
  assert.equal(expiredRenewable.canConnect, false)
  assert.equal(expiredRenewable.canRenew, true)

  // Expired with 0 renewals left -> Guest Access Expired
  const expiredFinal = resolveGuestState(
    makeSnapshot({
      guest: {
        status: 'expired',
        expiresAt: 1800000000,
        remainingSeconds: 0,
        renewalsLeft: 0,
      },
    }),
    0,
  )
  assert.equal(expiredFinal.kind, 'expired-final')
  assert.equal(expiredFinal.headline, 'Guest Access Expired')
  assert.equal(expiredFinal.canRenew, false)

  // Banned ALWAYS overrides remainingSeconds > 0 and renewalsLeft > 0
  const banned = resolveGuestState(
    makeSnapshot({
      guest: {
        status: 'banned',
        expiresAt: 1800099999,
        remainingSeconds: 18000,
        renewalsLeft: 3,
      },
    }),
    0,
  )
  assert.equal(banned.kind, 'banned')
  assert.equal(banned.canConnect, false)
  assert.equal(banned.canRenew, false)
  assert.equal(banned.canClaim, false)
})

test('join inspection guards unknown custom relays, active tunnel relay switches, and self-created direction conflicts', () => {
  const createdOnThisDevice = createInvitation({ relay: officialRelay, mode: 'send' })
  const parsedOwn = parseInvitation(createdOnThisDevice.token)
  assert.equal(parsedOwn.ok, true)

  const selfConflictSnapshot = makeSnapshot({
    profiles: [
      {
        id: 'own-p',
        label: 'My Invite',
        name: createdOnThisDevice.legs[0].name,
        direction: 'send',
        relay: officialRelay,
        localPort: 41111,
      },
    ],
  })
  const conflictCheck = inspectJoinInvitation(parsedOwn.invitation, selfConflictSnapshot, [])
  assert.match(conflictCheck.directionConflictMessage, /Direction conflict/)

  const customInvite = createInvitation({ relay: customRelay, mode: 'two-way' })
  const parsedCustom = parseInvitation(customInvite.token)
  assert.equal(parsedCustom.ok, true)

  const unknownRelayCheck = inspectJoinInvitation(
    parsedCustom.invitation,
    makeSnapshot({
      serviceReady: false,
      servicePort: null,
      tunnels: [
        {
          id: 't1',
          direction: 'send',
          name: 'active-hk',
          localPort: 42000,
          status: 'running',
          error: null,
        },
      ],
    }),
    [],
  )
  assert.equal(unknownRelayCheck.relayMatchesCurrent, false)
  assert.equal(unknownRelayCheck.isKnownRelay, false)
  assert.equal(unknownRelayCheck.requiresStopBeforeSwitch, true)
  assert.equal(unknownRelayCheck.exposesLocalT3, true)
  assert.equal(unknownRelayCheck.needsLocalT3Start, true)

  // Upgraded custom relay in snapshot.relay appears automatically in My Servers
  const myServers = collectMyServers(makeSnapshot({ relay: customRelay }), [])
  assert.equal(myServers.length, 1)
  assert.equal(myServers[0].host, customRelay.host)
  assert.equal(formatRelayName(officialRelay, officialRelay, legacyRelay, []), 'Hong Kong')
  assert.equal(
    formatRelayDisplay(legacyRelay, officialRelay, legacyRelay, []),
    'Legacy Hong Kong (150.109.74.164:7000)',
  )
})

test('wizard steps, reconnect priority, Linux copy guard, and zero Direct fallback', () => {
  const macOSForbiddenOnLinux = /\bthis Mac\b|Keychain|⌘/i
  const directForbidden = /\bchoose Direct\b|\bswitch to Direct\b|\bDirect T3 URL\b/i

  const guestState = resolveGuestState(makeSnapshot({ platform: 'linux' }), 0)
  const linuxGuide = getCredentialGuide('linux', guestState, true)
  assert.equal(linuxGuide.length, 3)
  for (const item of linuxGuide) {
    for (const text of [item.badge, item.title, item.holder, item.purpose, item.storageRule]) {
      assert.doesNotMatch(text, macOSForbiddenOnLinux)
      assert.doesNotMatch(text, directForbidden)
    }
  }

  const sampleErrors = [
    ['guest', 'Guest identity is banned on Hong Kong relay.'],
    ['guest', 'Guest token expired.'],
    ['tunnel', 'Relay access is missing or locked in Keychain.'],
    ['tunnel', 'The relay certificate could not be verified (x509).'],
    ['tunnel', 'Proxy name already exists on server.'],
    ['tunnel', 'Port 41200 is busy.'],
    ['tunnel', 'Start T3 Code on this device before accepting a connection.'],
    ['verify', 'Connection refused at 127.0.0.1:41200.'],
    ['pairing', 'Already linked.'],
    ['pairing', 'Target environment changed during pairing.'],
    ['pairing', 'One-time code expired.'],
  ]

  for (const [stage, raw] of sampleErrors) {
    const diag = classifyStepFailure(stage, raw, 'linux')
    assert.doesNotMatch(diag.hint, macOSForbiddenOnLinux)
    assert.doesNotMatch(diag.hint, directForbidden)
  }

  const block = evaluateReconnectBlocking(
    officialRelay,
    false,
    makeSnapshot({ platform: 'linux', frpcAvailable: false }),
  )
  assert.equal(block.reason, 'frpc-unavailable')
  assert.doesNotMatch(block.message, directForbidden)

  const createSteps = buildWizardSteps({
    entryMode: 'create',
    collaborationMode: 'two-way',
    relayReady: true,
    invitationValid: false,
    tunnelsStarted: true,
    tunnelError: false,
    needsSendPairing: true,
    sendVerified: true,
    sendLinkSkipped: true,
    sendLinked: false,
    pairingError: false,
  })
  assert.deepEqual(
    createSteps.map((s) => [s.id, s.status]),
    [
      ['mode-relay', 'done'],
      ['create-invite', 'done'],
      ['t3-pair', 'skipped'],
    ],
  )

  const tunnelSummary = describeTunnelStatus({
    id: 't-rec',
    direction: 'send',
    name: 'wc-11111111111111111111111111111111-a',
    localPort: 44010,
    status: 'reconnecting',
    error: null,
  })
  assert.equal(tunnelSummary.isReconnecting, true)

  // Reconnect recommendation prioritizes stopped profiles with valid T3 links
  const groups = buildPeerGroups(
    makeSnapshot({
      profiles: [
        {
          id: 'p-unlinked',
          label: 'New Peer',
          name: 'peer-new',
          direction: 'send',
          relay: officialRelay,
          localPort: 41001,
        },
        {
          id: 'p-linked',
          label: 'Linked Peer',
          name: 'peer-linked',
          direction: 'send',
          relay: officialRelay,
          localPort: 41002,
        },
      ],
      links: [
        {
          id: 'env-linked',
          name: 'Linked Peer',
          method: 'stcp',
          tunnelName: 'peer-linked',
          lastConnected: null,
          t3Version: '0.9.0',
          reachable: false,
          expired: false,
          access: 'approval-required',
        },
      ],
    }),
  )
  const recommended = getRecommendedReconnectGroups(groups)
  assert.equal(recommended[0].displayName, 'Linked Peer')
})

test('a stored credential waits for a server response and stays scoped to its relay', () => {
  const pending = makeSnapshot({ guest: null, credential: 'saved' })
  assert.equal(resolveGuestState(pending).canConnect, false)
  assert.equal(resolveGuestState(pending).canRefresh, true)
  const other = makeSnapshot({ relay: customRelay, credential: 'saved', guest: null })
  assert.equal(resolveGuestState(other, 0, officialRelay).canClaim, true)
  assert.equal(resolveGuestState(other).canConnect, true)
})
