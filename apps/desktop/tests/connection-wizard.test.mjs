import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildWizardSteps,
  classifyStepFailure,
  describeTunnelStatus,
  extractLoopbackPort,
  formatCredentialMissingNotice,
  formatRelayDisplay,
  getCredentialGuide,
  getRecommendedProfiles,
  matchProfileState,
  resolveRelayCredentialState,
  resolveSendLinkSkipState,
} from '../src/components/connectionWizard.ts'

const officialRelay = { host: 'hk.relay.workcody.app', port: 7000 }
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
    frpcAvailable: true,
    tunnels: [],
    profiles: [],
    ...overrides,
  }
}

test('wizard steps enforce direction first, then method, across send and receive flows', () => {
  const baseResolution = { kind: 'pair-needed', tunnelName: null, activeValidLinks: [] }

  const sendDirect = buildWizardSteps({
    direction: 'send',
    transport: 'direct',
    twoWayMode: false,
    serviceReady: true,
    sendTunnels: [],
    receiveTunnels: [],
    targetUrl: '',
    sendTunnelError: null,
    receiveTunnelError: null,
    linkError: null,
    sendLinkResolution: baseResolution,
    manualPairOverride: false,
  })
  assert.deepEqual(
    sendDirect.map((s) => [s.id, s.status]),
    [
      ['direction', 'done'],
      ['method', 'done'],
      ['pair', 'active'],
    ],
  )
  assert.match(sendDirect[2].detail, /Supervised/)

  const sendStcp = buildWizardSteps({
    direction: 'send',
    transport: 'stcp',
    twoWayMode: true,
    serviceReady: true,
    sendTunnels: [],
    receiveTunnels: [],
    targetUrl: '',
    sendTunnelError: null,
    receiveTunnelError: null,
    linkError: null,
    sendLinkResolution: baseResolution,
    manualPairOverride: false,
  })
  assert.deepEqual(
    sendStcp.map((s) => [s.id, s.status]),
    [
      ['direction', 'done'],
      ['method', 'done'],
      ['visitor-tunnel', 'active'],
      ['pair', 'pending'],
    ],
  )
  assert.match(sendStcp[0].detail, /A → B/)

  const receiveDirect = buildWizardSteps({
    direction: 'receive',
    transport: 'direct',
    twoWayMode: true,
    serviceReady: false,
    sendTunnels: [],
    receiveTunnels: [],
    targetUrl: '',
    sendTunnelError: null,
    receiveTunnelError: null,
    linkError: null,
    sendLinkResolution: baseResolution,
    manualPairOverride: false,
  })
  assert.deepEqual(
    receiveDirect.map((s) => [s.id, s.status]),
    [
      ['direction', 'done'],
      ['method', 'done'],
      ['local-t3', 'active'],
      ['inbound-pair', 'pending'],
    ],
  )
  assert.match(receiveDirect[0].detail, /B → A/)

  const receiveStcpReady = buildWizardSteps({
    direction: 'receive',
    transport: 'stcp',
    twoWayMode: false,
    serviceReady: true,
    sendTunnels: [],
    receiveTunnels: [
      {
        id: 't-rx',
        direction: 'receive',
        name: 'host-rx',
        localPort: 3773,
        status: 'running',
        error: null,
      },
    ],
    targetUrl: '',
    sendTunnelError: null,
    receiveTunnelError: null,
    linkError: null,
    sendLinkResolution: baseResolution,
    manualPairOverride: false,
  })
  assert.deepEqual(
    receiveStcpReady.map((s) => [s.id, s.status]),
    [
      ['direction', 'done'],
      ['method', 'done'],
      ['receive-tunnel', 'done'],
      ['inbound-pair', 'active'],
    ],
  )
})

test('saved connections prioritize reconnecting profiles with active T3 links and surface blocking prerequisites', () => {
  const profiles = [
    {
      id: 'p-running',
      label: 'Already Running Peer',
      name: 'peer-running',
      direction: 'send',
      relay: officialRelay,
      localPort: 41001,
    },
    {
      id: 'p-unlinked',
      label: 'New Saved Peer',
      name: 'peer-new',
      direction: 'send',
      relay: officialRelay,
      localPort: 41002,
    },
    {
      id: 'p-linked-stopped',
      label: 'Ubuntu Build Box',
      name: 'ubuntu-arm64',
      direction: 'send',
      relay: officialRelay,
      localPort: 41003,
    },
  ]

  const snapshot = makeSnapshot({
    profiles,
    tunnels: [
      {
        id: 'tun-1',
        direction: 'send',
        name: 'peer-running',
        localPort: 41001,
        status: 'running',
      },
    ],
    links: [
      {
        id: 'env-ubuntu',
        name: 'Ubuntu ARM64',
        method: 'stcp',
        tunnelName: 'ubuntu-arm64',
        lastConnected: '2026-12-26T06:00:00Z',
        t3Version: '0.9.0',
        reachable: false,
        expired: false,
        access: 'approval-required',
      },
    ],
  })

  const recommended = getRecommendedProfiles(snapshot, 'send')
  assert.equal(recommended[0].profile.id, 'p-linked-stopped')
  assert.equal(recommended[0].linkState, 'valid')
  assert.match(recommended[0].guidance, /skip pairing/i)

  const switchRelayBlocked = matchProfileState(
    {
      id: 'p-custom',
      label: 'Custom Relay Peer',
      name: 'custom-peer',
      direction: 'send',
      relay: customRelay,
      localPort: 42000,
    },
    snapshot,
  )
  assert.equal(switchRelayBlocked.blockedReason, 'switch-with-active-tunnels')
  assert.equal(switchRelayBlocked.linkState, 'unverified-relay')

  const receiveBlocked = matchProfileState(
    {
      id: 'p-rx',
      label: 'Host Local T3',
      name: 'host-mac',
      direction: 'receive',
      relay: officialRelay,
      localPort: null,
    },
    makeSnapshot({ serviceReady: false }),
  )
  assert.equal(receiveBlocked.blockedReason, 't3-service-not-ready')
})

test('existing valid T3 link skips pairing while expired link requires re-pairing', () => {
  const validLink = {
    id: 'env-1',
    name: 'Teammate MacBook',
    method: 'stcp',
    tunnelName: 'desk-mac',
    lastConnected: null,
    t3Version: '0.9.0',
    reachable: true,
    expired: false,
    access: 'approval-required',
  }
  const expiredLink = {
    ...validLink,
    id: 'env-2',
    name: 'Expired Workstation',
    tunnelName: 'old-box',
    expired: true,
  }

  const snapshot = makeSnapshot({
    links: [validLink, expiredLink],
    tunnels: [
      {
        id: 't-1',
        direction: 'send',
        name: 'desk-mac',
        localPort: 43111,
        status: 'running',
      },
      {
        id: 't-2',
        direction: 'send',
        name: 'old-box',
        localPort: 43112,
        status: 'running',
      },
    ],
  })

  // Typed STCP tunnel name matches valid link -> skip pairing
  const byName = resolveSendLinkSkipState({
    snapshot,
    transport: 'stcp',
    tunnelName: 'desk-mac',
    targetUrl: '',
  })
  assert.equal(byName.kind, 'skip-pairing')
  assert.equal(byName.tunnelStatus, 'running')
  assert.equal(byName.visitorUrl, 'http://127.0.0.1:43111')

  // Selected visitor URL (including from ConnectionsPane direct preset) matches valid link -> skip pairing
  const byVisitorUrl = resolveSendLinkSkipState({
    snapshot,
    transport: 'direct',
    tunnelName: '',
    targetUrl: 'http://127.0.0.1:43111',
  })
  assert.equal(byVisitorUrl.kind, 'skip-pairing')
  assert.equal(byVisitorUrl.link.id, 'env-1')

  // Wizard step marks pairing step as skipped unless manual override is toggled
  const skippedSteps = buildWizardSteps({
    direction: 'send',
    transport: 'stcp',
    twoWayMode: false,
    serviceReady: true,
    sendTunnels: snapshot.tunnels,
    receiveTunnels: [],
    targetUrl: 'http://127.0.0.1:43111',
    sendTunnelError: null,
    receiveTunnelError: null,
    linkError: null,
    sendLinkResolution: byVisitorUrl,
    manualPairOverride: false,
  })
  assert.equal(skippedSteps[3].status, 'skipped')

  const overriddenSteps = buildWizardSteps({
    direction: 'send',
    transport: 'stcp',
    twoWayMode: false,
    serviceReady: true,
    sendTunnels: snapshot.tunnels,
    receiveTunnels: [],
    targetUrl: 'http://127.0.0.1:43111',
    sendTunnelError: null,
    receiveTunnelError: null,
    linkError: null,
    sendLinkResolution: byVisitorUrl,
    manualPairOverride: true,
  })
  assert.equal(overriddenSteps[3].status, 'active')

  // Expired link does not skip pairing
  const expiredRes = resolveSendLinkSkipState({
    snapshot,
    transport: 'stcp',
    tunnelName: '',
    targetUrl: 'http://127.0.0.1:43112',
  })
  assert.equal(expiredRes.kind, 'expired-link')

  // HTTPS or unrelated URL keeps pairing form active
  const newPeerRes = resolveSendLinkSkipState({
    snapshot,
    transport: 'direct',
    tunnelName: '',
    targetUrl: 'https://peer.example.org',
  })
  assert.equal(newPeerRes.kind, 'pair-needed')
  assert.equal(extractLoopbackPort('https://peer.example.org'), null)
  assert.equal(extractLoopbackPort('http://127.0.0.1:43111'), 43111)
})

test('supports v0.1.4 Tunnel reconnecting/error and Snapshot.credential with hkTokenPresent fallback', () => {
  const reconnecting = describeTunnelStatus({
    id: 't-rec',
    direction: 'send',
    name: 'hk-peer',
    localPort: 44010,
    status: 'reconnecting',
    error: null,
  })
  assert.equal(reconnecting.label, 'Reconnecting')
  assert.equal(reconnecting.pillClass, 'pill-warn')
  assert.equal(reconnecting.isReconnecting, true)
  assert.match(reconnecting.detail, /duplicate tunnel/i)

  const failedWithError = describeTunnelStatus({
    id: 't-fail',
    direction: 'receive',
    name: 'hk-host',
    localPort: 3773,
    status: 'failed',
    error: 'The relay rejected authentication.',
  })
  assert.equal(failedWithError.isFailed, true)
  assert.equal(failedWithError.pillClass, 'pill-err')
  assert.equal(failedWithError.detail, 'The relay rejected authentication.')

  // Snapshot.credential takes precedence for the selected relay
  assert.equal(
    resolveRelayCredentialState(
      makeSnapshot({ credential: 'saved', hkTokenPresent: false }),
      officialRelay,
    ),
    'saved',
  )
  assert.equal(
    resolveRelayCredentialState(
      makeSnapshot({ credential: 'missing', hkTokenPresent: null }),
      officialRelay,
    ),
    'missing',
  )
  // Alternate relay does not inherit selected relay's credential state
  assert.equal(
    resolveRelayCredentialState(
      makeSnapshot({ relay: officialRelay, credential: 'saved' }),
      customRelay,
    ),
    'unchecked',
  )
  // Legacy hkTokenPresent fallback on Linux when Snapshot.credential is absent
  assert.equal(
    resolveRelayCredentialState(
      makeSnapshot({ platform: 'linux', hkTokenPresent: false }),
      officialRelay,
    ),
    'missing',
  )
  assert.equal(
    resolveRelayCredentialState(
      makeSnapshot({ platform: 'linux', hkTokenPresent: true }),
      officialRelay,
    ),
    'saved',
  )
  const legacyRelay = { host: '150.109.74.164', port: 7000 }
  assert.equal(
    formatRelayDisplay(legacyRelay, officialRelay, legacyRelay),
    'Legacy Hong Kong (150.109.74.164:7000)',
  )
})

test('three-credential guide and error diagnostics stay distinct and never emit macOS-only copy on Linux', () => {
  const macOSForbiddenOnLinux = /\bthis Mac\b|Keychain|⌘/i

  const linuxGuide = getCredentialGuide('linux', 'missing', true)
  assert.equal(linuxGuide.length, 3)
  assert.deepEqual(
    linuxGuide.map((item) => item.id),
    ['relay', 'stcp', 'pairing'],
  )
  for (const item of linuxGuide) {
    for (const text of [item.badge, item.title, item.holder, item.purpose, item.storageRule]) {
      assert.doesNotMatch(text, macOSForbiddenOnLinux)
    }
  }
  assert.doesNotMatch(formatCredentialMissingNotice('linux', true), macOSForbiddenOnLinux)
  assert.doesNotMatch(formatCredentialMissingNotice('linux', false), macOSForbiddenOnLinux)

  const sampleErrors = [
    ['tunnel', 'Relay access is missing or locked in Keychain.'],
    ['tunnel', 'The relay certificate could not be verified (x509).'],
    ['tunnel', 'Port 41200 is busy. Close its other listener before restarting this link.'],
    ['tunnel', 'Start T3 Code on this device before accepting a connection.'],
    ['pairing', 'Already linked. Review the existing access in T3 Code.'],
    ['pairing', 'Connection refused at 127.0.0.1:41200.'],
    ['pairing', 'Link failed. Check the address, service and one-time code in T3 Code.'],
  ]

  const categories = []
  for (const [stage, raw] of sampleErrors) {
    const diag = classifyStepFailure(stage, raw, 'linux')
    categories.push(diag.category)
    assert.doesNotMatch(diag.hint, macOSForbiddenOnLinux)
    assert.doesNotMatch(diag.retryLabel, macOSForbiddenOnLinux)
  }

  assert.deepEqual(categories, [
    'credential',
    'tls',
    'port-busy',
    't3-service',
    'already-linked',
    'unreachable',
    'pairing-code',
  ])
})

test('the native match covers direct addresses and never infers access from a different listener', () => {
  const direct = { id: 'direct', name: 'Remote', method: 'https', expired: false }
  const snapshot = makeSnapshot({ links: [direct] })
  const input = { snapshot, transport: 'direct', targetUrl: 'https://example.org', tunnelName: '' }
  assert.equal(resolveSendLinkSkipState(input).kind, 'pair-needed')
  const result = resolveSendLinkSkipState({ ...input, matchedId: direct.id })
  assert.equal(result.kind, 'skip-pairing')
  assert.equal(result.tunnelName, null)
  direct.expired = true
  assert.equal(resolveSendLinkSkipState({ ...input, matchedId: direct.id }).kind, 'expired-link')
  for (const endpoint of [
    'http://[::1]:43111',
    'http://127.0.0.2:43111',
    'http://127.0.0.1:43111/?token=example',
  ]) {
    assert.equal(extractLoopbackPort(endpoint), null)
  }
})
