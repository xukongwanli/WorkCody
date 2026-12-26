import { invoke } from '@tauri-apps/api/core'

export type Relay = { host: string; port: number }
export type Direction = 'send' | 'receive'
export type TunnelInput = {
  direction: Direction
  name: string
  secret: string
  expectedRelay: Relay
  servicePort?: number
}
export type Tunnel = {
  id: string
  direction: Direction
  name: string
  localPort: number
  status: 'starting' | 'running' | 'reconnecting' | 'failed'
  error: string | null
}
export type LinkInput = { url: string; code: string; access: 'approval-required' | 'read-only' }
export type Profile = {
  id: string
  label: string
  name: string
  direction: Direction
  relay: Relay
  localPort: number | null
}
export type ProfileInput = Omit<Profile, 'localPort' | 'id'> & { id?: string }
export type LinkedEnvironment = {
  method: 'https' | 'loopback' | 'stcp' | null
  tunnelName: string | null
  lastConnected: string | null
  t3Version: string | null
  id: string
  name: string
  reachable: boolean | null
  expired: boolean
  access: string | null
}
export type ReleaseCheck =
  | { status: 'available'; version: string; notes: string; installer: string | null }
  | { status: 'current'; version: string }
export type Snapshot = {
  platform: 'macos' | 'linux'
  hkTokenPresent: boolean | null
  deviceName: string
  t3Version: string | null
  codexVersion: string | null
  servicePort: number | null
  serviceReady: boolean
  links: LinkedEnvironment[]
  linksError: string | null
  relay: Relay | null
  officialRelay: Relay
  legacyRelay: Relay
  settingsError: string | null
  credential: 'unchecked' | 'missing' | 'saved'
  authentication: { checkedAt: number; elapsedMs: number; error: string | null } | null
  frpcAvailable: boolean
  tunnels: Tunnel[]
  profiles: Profile[]
}

export const api = {
  snapshot: () => invoke<Snapshot>('snapshot'),
  linkForUrl: (url: string) => invoke<string | null>('link_for_url', { url }),
  link: (input: LinkInput) => invoke<void>('link', { input }),
  unlink: (environmentId: string) => invoke<boolean>('unlink', { environmentId }),
  openT3: () => invoke<void>('open_t3'),
  checkForUpdates: () => invoke<ReleaseCheck>('check_for_updates'),
  downloadUpdate: (version: string) => invoke<string>('download_update', { version }),
  saveProfile: (input: ProfileInput) => invoke<void>('save_profile', { input }),
  forgetProfile: (id: string) => invoke<void>('forget_profile', { id }),
  openReleases: () => invoke<void>('open_releases'),
  testRelay: (input: Relay) => invoke<void>('test_relay', { input }),
  moveHkProfiles: () => invoke<void>('move_hk_profiles'),
  saveRelay: (input: Relay) => invoke<void>('save_relay', { input }),
  startTunnel: (input: TunnelInput) => invoke<void>('start_tunnel', { input }),
  stopTunnel: (id: string) => invoke<void>('stop_tunnel', { id }),
}
