import type { Relay } from './bridge'

export function extractErrorMessage(
  error: unknown,
  fallback: string,
  secretsToRedact: readonly string[] = [],
): string {
  let raw = ''
  if (typeof error === 'string') {
    raw = error.trim()
  } else if (error instanceof Error) {
    raw = error.message.trim()
  } else if (error && typeof error === 'object' && 'message' in error) {
    const candidate = (error as { message?: unknown }).message
    if (typeof candidate === 'string') {
      raw = candidate.trim()
    }
  }

  if (!raw) {
    return fallback
  }

  let sanitized = raw
  for (const secret of secretsToRedact) {
    const trimmed = secret.trim()
    if (trimmed.length >= 3 && sanitized.includes(trimmed)) {
      sanitized = sanitized.split(trimmed).join('[redacted]')
    }
  }
  return sanitized
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  if (lower === 'localhost' || lower === '::1' || lower === '[::1]') {
    return true
  }
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(lower)
}

export type UrlValidationResult =
  | { ok: true; normalized: string }
  | {
      ok: false
      reason: 'empty' | 'invalidSyntax' | 'unsupportedProtocol' | 'hasPathOrToken'
    }

export function validateT3Url(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty' }
  }
  if (/[\s\\@]/.test(trimmed)) {
    return { ok: false, reason: 'invalidSyntax' }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, reason: 'invalidSyntax' }
  }

  if (parsed.username || parsed.password || parsed.port === '0') {
    return { ok: false, reason: 'invalidSyntax' }
  }

  const isHttps = parsed.protocol === 'https:'
  const isLocalHttp = parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)
  if (!isHttps && !isLocalHttp) {
    return { ok: false, reason: 'unsupportedProtocol' }
  }

  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return { ok: false, reason: 'hasPathOrToken' }
  }

  return { ok: true, normalized: parsed.origin }
}

export type RelayValidationResult =
  | { ok: true; relay: Relay }
  | { ok: false; reason: 'emptyHost' | 'hostHasSchemeOrPort' | 'invalidPort' }

export function validateRelayInput(rawHost: string, rawPort: string): RelayValidationResult {
  const host = rawHost.trim()
  if (!host) {
    return { ok: false, reason: 'emptyHost' }
  }

  if (
    host.includes('://') ||
    host.includes('/') ||
    /\s/.test(host) ||
    (host.includes(':') && !host.startsWith('['))
  ) {
    return { ok: false, reason: 'hostHasSchemeOrPort' }
  }

  const cleanHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (!cleanHost) {
    return { ok: false, reason: 'emptyHost' }
  }

  const portResult = validatePortInput(rawPort)
  if (!portResult.ok) {
    return { ok: false, reason: 'invalidPort' }
  }

  return {
    ok: true,
    relay: { host: cleanHost, port: portResult.port },
  }
}

export function validatePortInput(rawPort: string): { ok: true; port: number } | { ok: false } {
  const trimmed = rawPort.trim()
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false }
  }
  const port = Number(trimmed)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false }
  }
  return { ok: true, port }
}

export type TunnelNameValidationResult =
  | { ok: true; name: string }
  | { ok: false; reason: 'empty' | 'invalidChars' }

export function validateTunnelName(rawName: string): TunnelNameValidationResult {
  const name = rawName.trim()
  if (!name) {
    return { ok: false, reason: 'empty' }
  }
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(name)) {
    return { ok: false, reason: 'invalidChars' }
  }
  return { ok: true, name }
}

function isPrintableAsciiGraphic(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 0x21 || code > 0x7e) {
      return false
    }
  }
  return true
}

export type SecretValidationResult =
  | { ok: true; secret: string }
  | { ok: false; reason: 'empty' | 'invalidFormat' }

export function validateTunnelSecret(rawSecret: string): SecretValidationResult {
  const trimmed = rawSecret.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty' }
  }
  if (
    trimmed.length < 16 ||
    trimmed.length > 256 ||
    trimmed.includes('{{') ||
    !isPrintableAsciiGraphic(trimmed)
  ) {
    return { ok: false, reason: 'invalidFormat' }
  }
  return { ok: true, secret: trimmed }
}

export type PairingCodeValidationResult =
  | { ok: true; code: string }
  | { ok: false; reason: 'empty' | 'invalidFormat' }

export function validatePairingCode(rawCode: string): PairingCodeValidationResult {
  const trimmed = rawCode.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty' }
  }
  if (
    trimmed.length > 2048 ||
    !isPrintableAsciiGraphic(trimmed) ||
    /[#/?]/.test(trimmed)
  ) {
    return { ok: false, reason: 'invalidFormat' }
  }
  return { ok: true, code: trimmed }
}

export function buildVisitorUrl(localPort: number): string {
  return `http://127.0.0.1:${localPort}`
}

const SECRET_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'

export function generateEphemeralSecret(length = 24): string {
  const alphabetLen = SECRET_ALPHABET.length
  const maxValidByte = Math.floor(256 / alphabetLen) * alphabetLen
  const chars: string[] = []
  const buffer = new Uint8Array(length * 2)

  while (chars.length < length) {
    window.crypto.getRandomValues(buffer)
    for (let i = 0; i < buffer.length && chars.length < length; i += 1) {
      const byte = buffer[i]
      if (byte < maxValidByte) {
        chars.push(SECRET_ALPHABET[byte % alphabetLen])
      }
    }
  }
  buffer.fill(0)
  return chars.join('')
}

export async function copyPlainText(value: string): Promise<boolean> {
  if (!value || !navigator.clipboard?.writeText) {
    return false
  }
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}
