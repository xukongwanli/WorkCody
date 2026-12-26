import type { Relay } from './bridge.ts'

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

  let sanitized = raw.replace(/\bwc1\.[A-Za-z0-9_-]+/g, '[redacted-invitation]')
  for (const secret of secretsToRedact) {
    const trimmed = secret.trim()
    if (trimmed.length >= 3 && sanitized.includes(trimmed)) {
      sanitized = sanitized.split(trimmed).join('[redacted]')
    }
  }
  return sanitized
}

export type RelayValidationResult =
  | { ok: true; relay: Relay }
  | { ok: false; reason: 'emptyHost' | 'hostHasSchemeOrPort' | 'invalidPort' }

export function validateRelayInput(rawHost: string, rawPort: string): RelayValidationResult {
  const host = rawHost.trim()
  if (!host) {
    return { ok: false, reason: 'emptyHost' }
  }

  // Only DNS labels or literal IP addresses may enter settings or an invitation.
  const cleanHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
  if (cleanHost.includes(':')) {
    try {
      if (!/^[0-9a-f:.]+$/i.test(cleanHost)) throw new Error()
      new URL(`https://[${cleanHost}]/`)
    } catch {
      return { ok: false, reason: 'hostHasSchemeOrPort' }
    }
  } else if (
    cleanHost !== host ||
    host.length > 253 ||
    !host.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  ) {
    return { ok: false, reason: 'hostHasSchemeOrPort' }
  }

  const portResult = validatePortInput(rawPort)
  if (!portResult.ok) {
    return { ok: false, reason: 'invalidPort' }
  }

  const normalized = cleanHost.toLowerCase() === 'hk.relay.workcody.app' ? cleanHost.toLowerCase() : cleanHost
  return { ok: true, relay: { host: normalized, port: portResult.port } }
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

export function isPrintableAsciiGraphic(value: string): boolean {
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
    trimmed.startsWith('wc1.') ||
    /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(trimmed) ||
    !isPrintableAsciiGraphic(trimmed) ||
    /[#/?]/.test(trimmed)
  ) {
    return { ok: false, reason: 'invalidFormat' }
  }
  return { ok: true, code: trimmed }
}

export function sanitizeDisplayLabel(rawLabel: string, maxLen = 80): string {
  let out = ''
  for (let i = 0; i < rawLabel.length; i += 1) {
    const code = rawLabel.charCodeAt(i)
    if (code >= 0x20 && code !== 0x7f) {
      out += rawLabel[i]
    }
  }
  return out.trim().slice(0, maxLen)
}

export async function copyPlainText(value: string): Promise<boolean> {
  if (!value || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false
  }
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}

export async function readClipboardText(): Promise<string | null> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    return null
  }
  try {
    return await navigator.clipboard.readText()
  } catch {
    return null
  }
}
