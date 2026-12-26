import type { CollaborationMode, Direction, Relay } from './bridge.ts'
import { validateRelayInput, validateTunnelSecret } from './utils.ts'

export type TunnelSlot = 'a' | 'b'

export interface StructuredTunnelName {
  groupId: string
  slot: TunnelSlot
  name: string
}

export const INVITATION_PREFIX = 'wc1.'
const STRUCTURED_NAME_RE = /^wc-([0-9a-f]{32})-([ab])$/
const GROUP_ID_RE = /^[0-9a-f]{32}$/
const SECRET_32_B64_RE = /^[A-Za-z0-9_-]{43}$/
const HEX_ALPHABET = '0123456789abcdef'

function getWebCrypto(): Crypto {
  const cryptoObj = globalThis.crypto
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Web Crypto is unavailable in this environment.')
  }
  return cryptoObj
}

// Invitations are bounded to 2 KiB. Require the canonical, unpadded encoding
// so altered trailing bits cannot create aliases for an existing secret.
export function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function decodeBase64UrlStrict(encoded: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{1,2048}$/.test(encoded) || encoded.length % 4 === 1) return null
  const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'))
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
  if (encodeBase64Url(bytes) === encoded) return bytes
  bytes.fill(0)
  return null
}

export function formatStructuredTunnelName(groupId: string, slot: TunnelSlot): string {
  if (!GROUP_ID_RE.test(groupId) || (slot !== 'a' && slot !== 'b')) {
    throw new Error('Invalid structured tunnel group ID or slot.')
  }
  return `wc-${groupId}-${slot}`
}

export function parseStructuredTunnelName(rawName: string): StructuredTunnelName | null {
  if (typeof rawName !== 'string') {
    return null
  }
  const trimmed = rawName.trim()
  const match = STRUCTURED_NAME_RE.exec(trimmed)
  if (!match) {
    return null
  }
  return {
    groupId: match[1],
    slot: match[2] as TunnelSlot,
    name: trimmed,
  }
}

export function generateGroupId(): string {
  const bytes = new Uint8Array(16)
  getWebCrypto().getRandomValues(bytes)
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]
    hex += HEX_ALPHABET[(b >> 4) & 0x0f] + HEX_ALPHABET[b & 0x0f]
  }
  bytes.fill(0)
  return hex
}

export function generateUniqueGroupId(existingNames?: Iterable<string>): string {
  const taken = new Set<string>()
  if (existingNames) {
    for (const item of existingNames) {
      taken.add(item.trim())
    }
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = generateGroupId()
    if (
      !taken.has(formatStructuredTunnelName(candidate, 'a')) &&
      !taken.has(formatStructuredTunnelName(candidate, 'b'))
    ) {
      return candidate
    }
  }
  throw new Error('Could not allocate a unique tunnel name. Retry creating the invitation.')
}

export function generateTunnelSecret32(): string {
  const bytes = new Uint8Array(32)
  getWebCrypto().getRandomValues(bytes)
  const secret = encodeBase64Url(bytes)
  bytes.fill(0)
  return secret
}

export function isValidSecret32(secret: string): boolean {
  if (!SECRET_32_B64_RE.test(secret)) {
    return false
  }
  const check = validateTunnelSecret(secret)
  if (!check.ok) {
    return false
  }
  const decoded = decodeBase64UrlStrict(secret)
  if (!decoded) {
    return false
  }
  const validLen = decoded.length === 32
  decoded.fill(0)
  return validLen
}

export function reverseDirection(direction: Direction): Direction {
  return direction === 'send' ? 'receive' : 'send'
}

export function reverseCollaborationMode(mode: CollaborationMode): CollaborationMode {
  if (mode === 'send') return 'receive'
  if (mode === 'receive') return 'send'
  return 'two-way'
}

export interface InvitationCreatorLeg {
  slot: TunnelSlot
  name: string
  creatorDirection: Direction
  secret: string
}

export interface CreatedInvitation {
  token: string
  version: 1
  relay: Relay
  groupId: string
  creatorMode: CollaborationMode
  legs: InvitationCreatorLeg[]
}

export interface JoinedTunnelLeg {
  slot: TunnelSlot
  name: string
  creatorDirection: Direction
  localDirection: Direction
  secret: string
}

export interface ParsedInvitation {
  version: 1
  relay: Relay
  groupId: string
  creatorMode: CollaborationMode
  joinerMode: CollaborationMode
  legs: JoinedTunnelLeg[]
}

export type InvitationParseErrorReason =
  | 'empty'
  | 'invalidPrefix'
  | 'invalidEncoding'
  | 'unsupportedVersion'
  | 'forbiddenFields'
  | 'invalidRelay'
  | 'invalidGroup'
  | 'invalidTunnels'
  | 'invalidSecret'
  | 'duplicateSecrets'

export type InvitationParseResult =
  | { ok: true; invitation: ParsedInvitation }
  | { ok: false; reason: InvitationParseErrorReason; message: string }

interface RawInvitationPayloadV1 {
  v: 1
  relay: { host: string; port: number }
  group: string
  tunnels: Array<{
    slot: TunnelSlot
    direction: Direction
    secret: string
  }>
}

function encodeInvitationPayload(payload: RawInvitationPayloadV1): string {
  const json = JSON.stringify(payload)
  const bytes = new TextEncoder().encode(json)
  const token = INVITATION_PREFIX + encodeBase64Url(bytes)
  bytes.fill(0)
  return token
}

export function createInvitation(params: {
  relay: Relay
  mode: CollaborationMode
  existingNames?: Iterable<string>
}): CreatedInvitation {
  const relayCheck = validateRelayInput(params.relay.host, String(params.relay.port))
  if (!relayCheck.ok) {
    throw new Error('Select a valid relay server before creating an invitation.')
  }
  const relay = relayCheck.relay
  const groupId = generateUniqueGroupId(params.existingNames)
  const legs: InvitationCreatorLeg[] = []

  if (params.mode === 'send') {
    legs.push({
      slot: 'a',
      name: formatStructuredTunnelName(groupId, 'a'),
      creatorDirection: 'send',
      secret: generateTunnelSecret32(),
    })
  } else if (params.mode === 'receive') {
    legs.push({
      slot: 'b',
      name: formatStructuredTunnelName(groupId, 'b'),
      creatorDirection: 'receive',
      secret: generateTunnelSecret32(),
    })
  } else {
    const secretA = generateTunnelSecret32()
    const secretB = generateTunnelSecret32()
    if (secretB === secretA) throw new Error('Could not generate independent tunnel secrets.')
    legs.push(
      {
        slot: 'a',
        name: formatStructuredTunnelName(groupId, 'a'),
        creatorDirection: 'send',
        secret: secretA,
      },
      {
        slot: 'b',
        name: formatStructuredTunnelName(groupId, 'b'),
        creatorDirection: 'receive',
        secret: secretB,
      },
    )
  }

  const token = encodeInvitationPayload({
    v: 1,
    relay,
    group: groupId,
    tunnels: legs.map((leg) => ({
      slot: leg.slot,
      direction: leg.creatorDirection,
      secret: leg.secret,
    })),
  })

  return {
    token,
    version: 1,
    relay,
    groupId,
    creatorMode: params.mode,
    legs,
  }
}

export type RegeneratedReceiveCredential =
  | {
      kind: 'invitation'
      tunnelName: string
      secret: string
      invitation: CreatedInvitation
    }
  | {
      kind: 'legacy-secret'
      tunnelName: string
      secret: string
    }

export function regenerateReceiveCredential(params: {
  relay: Relay
  tunnelName: string
}): RegeneratedReceiveCredential {
  const relayCheck = validateRelayInput(params.relay.host, String(params.relay.port))
  if (!relayCheck.ok) {
    throw new Error('Invalid relay server for regenerating tunnel credentials.')
  }
  const relay = relayCheck.relay
  const secret = generateTunnelSecret32()
  const structured = parseStructuredTunnelName(params.tunnelName)

  if (!structured) {
    return {
      kind: 'legacy-secret',
      tunnelName: params.tunnelName.trim(),
      secret,
    }
  }

  const leg: InvitationCreatorLeg = {
    slot: structured.slot,
    name: structured.name,
    creatorDirection: 'receive',
    secret,
  }
  const token = encodeInvitationPayload({
    v: 1,
    relay,
    group: structured.groupId,
    tunnels: [
      {
        slot: structured.slot,
        direction: 'receive',
        secret,
      },
    ],
  })

  return {
    kind: 'invitation',
    tunnelName: structured.name,
    secret,
    invitation: {
      token,
      version: 1,
      relay,
      groupId: structured.groupId,
      creatorMode: 'receive',
      legs: [leg],
    },
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function hasExactKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(record)
  if (keys.length !== allowed.length) {
    return false
  }
  return allowed.every((k) => Object.prototype.hasOwnProperty.call(record, k))
}

export function parseInvitation(rawInput: string): InvitationParseResult {
  const trimmed = typeof rawInput === 'string' ? rawInput.trim() : ''
  if (!trimmed) {
    return {
      ok: false,
      reason: 'empty',
      message: 'Paste the WorkCody invitation from your teammate.',
    }
  }
  if (!trimmed.startsWith(INVITATION_PREFIX)) {
    return {
      ok: false,
      reason: 'invalidPrefix',
      message: 'Invalid invitation format. Copy the complete wc1. invitation from WorkCody.',
    }
  }

  const encoded = trimmed.slice(INVITATION_PREFIX.length)
  if (encoded.length < 24 || encoded.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    return {
      ok: false,
      reason: 'invalidEncoding',
      message: 'This invitation appears truncated or corrupted. Ask your teammate to copy it again.',
    }
  }

  const decodedBytes = decodeBase64UrlStrict(encoded)
  if (!decodedBytes) {
    return {
      ok: false,
      reason: 'invalidEncoding',
      message: 'Could not decode this invitation. Check for missing or modified characters.',
    }
  }

  let parsedUnknown: unknown
  try {
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(decodedBytes)
    parsedUnknown = JSON.parse(jsonText)
  } catch {
    return {
      ok: false,
      reason: 'invalidEncoding',
      message: 'This invitation payload is malformed. Ask your teammate for a fresh copy.',
    }
  } finally {
    decodedBytes.fill(0)
  }

  if (!isPlainRecord(parsedUnknown)) {
    return {
      ok: false,
      reason: 'invalidEncoding',
      message: 'This invitation payload is malformed.',
    }
  }

  if (!('v' in parsedUnknown) || typeof parsedUnknown.v !== 'number') {
    return {
      ok: false,
      reason: 'unsupportedVersion',
      message: 'Missing invitation format version.',
    }
  }
  if (parsedUnknown.v !== 1) {
    return {
      ok: false,
      reason: 'unsupportedVersion',
      message: `Unsupported invitation version (v${String(parsedUnknown.v)}). Update WorkCody on both devices.`,
    }
  }

  if (!hasExactKeys(parsedUnknown, ['v', 'relay', 'group', 'tunnels'])) {
    return {
      ok: false,
      reason: 'forbiddenFields',
      message:
        'Rejected invitation containing unexpected fields. Invitations must never include relay tokens or T3 pairing codes.',
    }
  }

  const rawRelay = parsedUnknown.relay
  if (
    !isPlainRecord(rawRelay) ||
    !hasExactKeys(rawRelay, ['host', 'port']) ||
    typeof rawRelay.host !== 'string' ||
    typeof rawRelay.port !== 'number' ||
    !Number.isInteger(rawRelay.port)
  ) {
    return {
      ok: false,
      reason: 'invalidRelay',
      message: 'Invitation contains an invalid relay server specification.',
    }
  }

  const relayCheck = validateRelayInput(rawRelay.host, String(rawRelay.port))
  if (!relayCheck.ok || relayCheck.relay.host !== rawRelay.host) {
    return {
      ok: false,
      reason: 'invalidRelay',
      message: 'Invitation relay server hostname or port is invalid.',
    }
  }

  const groupId = parsedUnknown.group
  if (typeof groupId !== 'string' || !GROUP_ID_RE.test(groupId)) {
    return {
      ok: false,
      reason: 'invalidGroup',
      message: 'Invitation group identifier must be a 32-character lowercase hexadecimal ID.',
    }
  }

  const rawTunnels = parsedUnknown.tunnels
  if (!Array.isArray(rawTunnels) || (rawTunnels.length !== 1 && rawTunnels.length !== 2)) {
    return {
      ok: false,
      reason: 'invalidTunnels',
      message: 'Invitation must specify one or two directional STCP tunnels.',
    }
  }

  const legs: JoinedTunnelLeg[] = []
  for (const item of rawTunnels) {
    if (!isPlainRecord(item) || !hasExactKeys(item, ['slot', 'direction', 'secret'])) {
      return {
        ok: false,
        reason: 'forbiddenFields',
        message: 'Invitation tunnel entry contains unexpected or missing fields.',
      }
    }
    const { slot, direction, secret } = item
    if (slot !== 'a' && slot !== 'b') {
      return {
        ok: false,
        reason: 'invalidTunnels',
        message: 'Invitation tunnel slot must be "a" or "b".',
      }
    }
    if (direction !== 'send' && direction !== 'receive') {
      return {
        ok: false,
        reason: 'invalidTunnels',
        message: 'Invitation tunnel direction must be "send" or "receive".',
      }
    }
    if (typeof secret !== 'string' || !isValidSecret32(secret)) {
      return {
        ok: false,
        reason: 'invalidSecret',
        message: 'Invitation tunnel secret must be an exact 32-byte random key.',
      }
    }
    legs.push({
      slot,
      name: formatStructuredTunnelName(groupId, slot),
      creatorDirection: direction,
      localDirection: reverseDirection(direction),
      secret,
    })
  }

  if (legs.length === 2) {
    if (legs[0].slot === legs[1].slot || legs[0].creatorDirection === legs[1].creatorDirection) {
      return {
        ok: false,
        reason: 'invalidTunnels',
        message: 'Two-way invitations require two distinct slots (-a and -b) and opposite directions.',
      }
    }
    if (legs[0].secret === legs[1].secret) {
      return {
        ok: false,
        reason: 'duplicateSecrets',
        message: 'Two-way invitations must use two independent 32-byte tunnel secrets.',
      }
    }
  }

  const creatorMode: CollaborationMode =
    legs.length === 2 ? 'two-way' : legs[0].creatorDirection === 'send' ? 'send' : 'receive'

  return {
    ok: true,
    invitation: {
      version: 1,
      relay: relayCheck.relay,
      groupId,
      creatorMode,
      joinerMode: reverseCollaborationMode(creatorMode),
      legs,
    },
  }
}

export type ReconnectMatchResult =
  | {
      ok: true
      perspective: 'creator' | 'joiner'
      matched: Array<{ name: string; direction: Direction; secret: string }>
    }
  | { ok: false; message: string }

export function matchInvitationToSavedLegs(
  invitation: ParsedInvitation,
  targets: readonly { name: string; direction: Direction; relay: Relay }[],
): ReconnectMatchResult {
  if (targets.length === 0) {
    return { ok: false, message: 'No saved tunnel selected to reconnect.' }
  }

  for (const target of targets) {
    if (
      target.relay.host !== invitation.relay.host ||
      target.relay.port !== invitation.relay.port
    ) {
      return {
        ok: false,
        message: `Invitation relay (${invitation.relay.host}:${invitation.relay.port}) does not match this connection’s relay (${target.relay.host}:${target.relay.port}).`,
      }
    }
  }

  let perspective: 'creator' | 'joiner' | null = null
  const matched: Array<{ name: string; direction: Direction; secret: string }> = []

  for (const target of targets) {
    const leg = invitation.legs.find((item) => item.name === target.name)
    if (!leg) {
      continue
    }
    const legPerspective: 'creator' | 'joiner' | null =
      target.direction === leg.creatorDirection
        ? 'creator'
        : target.direction === leg.localDirection
          ? 'joiner'
          : null
    if (!legPerspective) {
      return {
        ok: false,
        message: `Tunnel "${target.name}" direction does not match this invitation.`,
      }
    }
    if (perspective && perspective !== legPerspective) {
      return {
        ok: false,
        message: 'Tunnel directions in this group conflict with the pasted invitation.',
      }
    }
    perspective = legPerspective
    matched.push({
      name: target.name,
      direction: target.direction,
      secret: leg.secret,
    })
  }

  if (!perspective || matched.length === 0) {
    return {
      ok: false,
      message: 'This invitation belongs to a different connection ID.',
    }
  }

  return {
    ok: true,
    perspective,
    matched,
  }
}
