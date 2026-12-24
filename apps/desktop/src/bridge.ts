import { invoke } from '@tauri-apps/api/core'

export type Relay = { host: string; port: number }
export type Direction = 'send' | 'receive'
export type TunnelInput = { direction: Direction; name: string; secret: string; servicePort?: number }
export type Tunnel = {
  id: string
  direction: Direction
  name: string
  localPort: number
  status: 'starting' | 'running' | 'failed'
}
export type LinkInput = { url: string; code: string; access: 'approval-required' | 'read-only' }
export type LinkedEnvironment = { id: string; name: string; reachable: boolean | null; expired: boolean; access: string | null }
export type ReleaseCheck =
  | { status: 'available'; version: string; notes: string }
  | { status: 'current'; version: string }
  | { status: 'unpublished' }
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
  frpcAvailable: boolean
  tunnels: Tunnel[]
}

export const api = {
  snapshot: () => invoke<Snapshot>('snapshot'),
  link: (input: LinkInput) => invoke<void>('link', { input }),
  unlink: (environmentId: string) => invoke<boolean>('unlink', { environmentId }),
  openT3: () => invoke<void>('open_t3'),
  checkForUpdates: (useCli: boolean) => invoke<ReleaseCheck>('check_for_updates', { useCli }),
  openReleases: () => invoke<void>('open_releases'),
  saveRelay: (input: Relay) => invoke<void>('save_relay', { input }),
  startTunnel: (input: TunnelInput) => invoke<void>('start_tunnel', { input }),
  stopTunnel: (id: string) => invoke<void>('stop_tunnel', { id }),
}
