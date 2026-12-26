import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createInvitation,
  decodeBase64UrlStrict,
  encodeBase64Url,
  formatStructuredTunnelName,
  generateTunnelSecret32,
  generateUniqueGroupId,
  isValidSecret32,
  matchInvitationToSavedLegs,
  parseInvitation,
  parseStructuredTunnelName,
  regenerateReceiveCredential,
} from '../src/invitation.ts'
import { extractErrorMessage, validateTunnelName, validateTunnelSecret } from '../src/utils.ts'

const hkRelay = { host: 'hk.relay.workcody.app', port: 7000 }
const customRelay = { host: 'frp.team.example', port: 7443 }

function encodeJsonToken(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj))
  return 'wc1.' + encodeBase64Url(bytes)
}

test('Web Crypto generates wc-<32 lowercase hex>-a|-b tunnel names and independent 32-byte secrets', () => {
  const twoWay = createInvitation({
    relay: hkRelay,
    mode: 'two-way',
  })

  assert.match(twoWay.groupId, /^[0-9a-f]{32}$/)
  assert.equal(twoWay.legs.length, 2)
  assert.equal(twoWay.legs[0].name, `wc-${twoWay.groupId}-a`)
  assert.equal(twoWay.legs[1].name, `wc-${twoWay.groupId}-b`)
  assert.equal(twoWay.legs[0].creatorDirection, 'send')
  assert.equal(twoWay.legs[1].creatorDirection, 'receive')

  for (const leg of twoWay.legs) {
    assert.equal(validateTunnelName(leg.name).ok, true)
    assert.equal(validateTunnelSecret(leg.secret).ok, true)
    assert.equal(isValidSecret32(leg.secret), true)
    const rawBytes = decodeBase64UrlStrict(leg.secret)
    assert.ok(rawBytes)
    assert.equal(rawBytes.length, 32)
  }
  assert.notEqual(twoWay.legs[0].secret, twoWay.legs[1].secret)

  // Structured parser accepts wc-<32hex>-a|-b and rejects legacy or malformed names
  const parsedA = parseStructuredTunnelName(twoWay.legs[0].name)
  assert.deepEqual(parsedA, {
    groupId: twoWay.groupId,
    slot: 'a',
    name: twoWay.legs[0].name,
  })
  for (const nonStructured of [
    'desk-visitor',
    `wc-${twoWay.groupId.toUpperCase()}-a`,
    `wc-${twoWay.groupId}-c`,
    'wc-0123456789abcdef-a',
  ]) {
    assert.equal(parseStructuredTunnelName(nonStructured), null)
  }

  // Unique generator avoids taken names
  const unique = generateUniqueGroupId([twoWay.legs[0].name, twoWay.legs[1].name])
  assert.match(unique, /^[0-9a-f]{32}$/)
})

test('parseInvitation strictly validates and reverses creator directions for joiner', () => {
  const sendInvite = createInvitation({ relay: hkRelay, mode: 'send' })
  const sendParsed = parseInvitation(`  ${sendInvite.token}\n`)
  assert.equal(sendParsed.ok, true)
  assert.equal(sendParsed.invitation.creatorMode, 'send')
  assert.equal(sendParsed.invitation.joinerMode, 'receive')
  assert.equal(sendParsed.invitation.legs.length, 1)
  assert.equal(sendParsed.invitation.legs[0].name, `wc-${sendInvite.groupId}-a`)
  assert.equal(sendParsed.invitation.legs[0].creatorDirection, 'send')
  assert.equal(sendParsed.invitation.legs[0].localDirection, 'receive')
  assert.equal(sendParsed.invitation.legs[0].secret, sendInvite.legs[0].secret)

  const receiveInvite = createInvitation({ relay: customRelay, mode: 'receive' })
  const receiveParsed = parseInvitation(receiveInvite.token)
  assert.equal(receiveParsed.ok, true)
  assert.equal(receiveParsed.invitation.creatorMode, 'receive')
  assert.equal(receiveParsed.invitation.joinerMode, 'send')
  assert.equal(receiveParsed.invitation.legs[0].name, `wc-${receiveInvite.groupId}-b`)
  assert.equal(receiveParsed.invitation.legs[0].localDirection, 'send')
  assert.deepEqual(receiveParsed.invitation.relay, customRelay)

  const twoWayInvite = createInvitation({ relay: hkRelay, mode: 'two-way' })
  const twoWayParsed = parseInvitation(twoWayInvite.token)
  assert.equal(twoWayParsed.ok, true)
  assert.equal(twoWayParsed.invitation.creatorMode, 'two-way')
  assert.equal(twoWayParsed.invitation.joinerMode, 'two-way')
  assert.deepEqual(
    twoWayParsed.invitation.legs.map((l) => [l.slot, l.creatorDirection, l.localDirection]),
    [
      ['a', 'send', 'receive'],
      ['b', 'receive', 'send'],
    ],
  )
})

test('parseInvitation rejects URLs, extra fields, non-32-byte secrets, duplicate secrets, and bad base64url', () => {
  const validSecretA = generateTunnelSecret32()
  const validSecretB = generateTunnelSecret32()
  const group = '0123456789abcdef0123456789abcdef'

  assert.equal(parseInvitation('').reason, 'empty')
  assert.equal(parseInvitation('https://hk.relay.workcody.app:7000').reason, 'invalidPrefix')
  assert.equal(parseInvitation('wc1.not valid base64!').reason, 'invalidEncoding')

  // Non-canonical trailing bits on 43-char base64url secret (last char 'B' has bit 0 set)
  const nonCanonicalSecret = 'A'.repeat(42) + 'B'
  assert.equal(isValidSecret32(nonCanonicalSecret), false)

  const badCases = [
    [
      encodeJsonToken({
        v: 2,
        relay: hkRelay,
        group,
        tunnels: [{ slot: 'a', direction: 'send', secret: validSecretA }],
      }),
      'unsupportedVersion',
    ],
    [
      encodeJsonToken({
        v: 1,
        relay: hkRelay,
        group,
        token: 'leaked-relay-token',
        tunnels: [{ slot: 'a', direction: 'send', secret: validSecretA }],
      }),
      'forbiddenFields',
    ],
    [
      encodeJsonToken({
        v: 1,
        relay: { host: 'https://hk.relay.workcody.app', port: 7000 },
        group,
        tunnels: [{ slot: 'a', direction: 'send', secret: validSecretA }],
      }),
      'invalidRelay',
    ],
    [
      encodeJsonToken({
        v: 1,
        relay: hkRelay,
        group: 'UPPERCASE0123456789abcdef0123456',
        tunnels: [{ slot: 'a', direction: 'send', secret: validSecretA }],
      }),
      'invalidGroup',
    ],
    [
      encodeJsonToken({
        v: 1,
        relay: hkRelay,
        group,
        tunnels: [{ slot: 'a', direction: 'send', secret: 'short-16char-secret!!' }],
      }),
      'invalidSecret',
    ],
    [
      encodeJsonToken({
        v: 1,
        relay: hkRelay,
        group,
        tunnels: [
          { slot: 'a', direction: 'send', secret: validSecretA },
          { slot: 'b', direction: 'receive', secret: validSecretA },
        ],
      }),
      'duplicateSecrets',
    ],
    [
      encodeJsonToken({
        v: 1,
        relay: hkRelay,
        group,
        tunnels: [
          { slot: 'a', direction: 'send', secret: validSecretA },
          { slot: 'a', direction: 'receive', secret: validSecretB },
        ],
      }),
      'invalidTunnels',
    ],
  ]

  for (const [token, expectedReason] of badCases) {
    const res = parseInvitation(token)
    assert.equal(res.ok, false)
    assert.equal(res.reason, expectedReason)
  }
})

test('saved leg matching supports creator and joiner reconnects and rejects mismatches; receive secret rotation preserves group & slot', () => {
  const invite = createInvitation({ relay: hkRelay, mode: 'two-way' })
  const parsed = parseInvitation(invite.token)
  assert.equal(parsed.ok, true)

  const nameA = formatStructuredTunnelName(invite.groupId, 'a')
  const nameB = formatStructuredTunnelName(invite.groupId, 'b')

  // Creator reconnects both legs
  const creatorMatch = matchInvitationToSavedLegs(parsed.invitation, [
    { name: nameA, direction: 'send', relay: hkRelay },
    { name: nameB, direction: 'receive', relay: hkRelay },
  ])
  assert.equal(creatorMatch.ok, true)
  assert.equal(creatorMatch.perspective, 'creator')
  assert.equal(creatorMatch.matched.length, 2)

  // Joiner reconnects both legs (reversed directions)
  const joinerMatch = matchInvitationToSavedLegs(parsed.invitation, [
    { name: nameA, direction: 'receive', relay: hkRelay },
    { name: nameB, direction: 'send', relay: hkRelay },
  ])
  assert.equal(joinerMatch.ok, true)
  assert.equal(joinerMatch.perspective, 'joiner')
  assert.equal(joinerMatch.matched.length, 2)

  // Relay mismatch rejected
  const wrongRelay = matchInvitationToSavedLegs(parsed.invitation, [
    { name: nameA, direction: 'send', relay: customRelay },
  ])
  assert.equal(wrongRelay.ok, false)

  // Proxy rotates receive tunnel secret without changing group or slot
  const rotated = regenerateReceiveCredential({
    relay: hkRelay,
    tunnelName: nameB,
  })
  assert.equal(rotated.kind, 'invitation')
  assert.equal(rotated.tunnelName, nameB)
  assert.notEqual(rotated.secret, invite.legs[1].secret)

  const peerParsedRotated = parseInvitation(rotated.invitation.token)
  assert.equal(peerParsedRotated.ok, true)
  assert.equal(peerParsedRotated.invitation.groupId, invite.groupId)
  assert.equal(peerParsedRotated.invitation.joinerMode, 'send')
  assert.equal(peerParsedRotated.invitation.legs[0].name, nameB)
  assert.equal(peerParsedRotated.invitation.legs[0].localDirection, 'send')
  assert.equal(peerParsedRotated.invitation.legs[0].secret, rotated.secret)

  // Legacy receive tunnel rotation returns raw 32-byte secret
  const legacyRotated = regenerateReceiveCredential({
    relay: hkRelay,
    tunnelName: 'legacy-mac-rx',
  })
  assert.equal(legacyRotated.kind, 'legacy-secret')
  assert.equal(isValidSecret32(legacyRotated.secret), true)

  // Error extractor always scrubs wc1. tokens and secrets
  const scrubbed = extractErrorMessage(
    new Error(`Failed for ${invite.token} with key ${rotated.secret}`),
    'fallback',
    [rotated.secret],
  )
  assert.equal(scrubbed.includes(invite.token), false)
  assert.equal(scrubbed.includes(rotated.secret), false)
})

test('invitation and Guest credentials never qualify as a pairing code', async () => {
  const { validatePairingCode, validateRelayInput } = await import('../src/utils.ts')
  const invitation = createInvitation({ relay: hkRelay, mode: 'two-way' })
  assert.equal(validatePairingCode(invitation.token).ok, false)
  assert.equal(validatePairingCode('1'.repeat(64) + '.' + 'f'.repeat(64)).ok, false)
  assert.equal(validatePairingCode('pairing-only').ok, true)
  for (const host of ['name@domain.test', 'bad..host', 'relay#wrong', 'host?x', 'wrong:7000', '-invalid']) {
    assert.equal(validateRelayInput(host, '7000').ok, false)
  }
  assert.equal(validateRelayInput('[::1]', '7000').relay.host, '::1')
  assert.equal(validateRelayInput('::1', '7000').ok, true)
})
