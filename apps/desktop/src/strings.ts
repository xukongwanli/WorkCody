export const enStrings = {
  app: {
    name: 'WorkCody',
    subtitle: 'T3 Code connections',
    localDeviceFallback: 'This device',
    loadingSnapshot: 'Checking local T3 Code readiness…',
    snapshotFailedTitle: 'Unable to read local status',
    retry: 'Retry',
  },
  about: {
    title: 'About WorkCody',
    close: 'Close',
    installed: 'Installed version',
    check: 'Check for Updates',
    checking: 'Checking GitHub…',
    releases: 'GitHub Releases',
    source: 'Check the latest stable release from xukongwanli/WorkCody on GitHub.',
    private: 'Use my GitHub CLI login for private releases',
    current: 'WorkCody is up to date.',
    latest: (version: string) => `No newer release. Latest on GitHub · v${version}`,
    unpublished: 'No stable release has been published yet.',
    available: 'Update Available',
    notes: 'Release notes',
    noNotes: 'No release notes were provided.',
    failed: 'Could not check for updates. Try again later.',
    openFailed: 'Could not open GitHub Releases.',
  },
  toolbar: {
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    refreshShortcutTitle: (linux: boolean) => linux ? 'Refresh local status (Ctrl+R)' : 'Refresh local status (⌘R)',
    openT3: 'Open T3 Code',
    openT3Title: (linux: boolean) => linux ? 'Open the local T3 service in your browser' : 'Launch or focus T3 Code',
    newConnection: 'New Connection',
    themeGroupLabel: 'Appearance',
    themeSystem: 'Auto',
    themeLight: 'Light',
    themeDark: 'Dark',
  },
  tabs: {
    workspaceLabel: 'Workspace views',
    connections: 'Connections',
    newConnection: 'New Connection',
  },
  readiness: {
    heading: 'This device',
    subheading: 'This device',
    overallReady: 'Ready',
    overallAttention: 'Needs attention',
    t3ServiceLabel: 'T3 Local Service',
    t3ServiceReady: (port: number | null) =>
      port !== null ? `Listening · 127.0.0.1:${port}` : 'Running on loopback',
    t3ServiceNotReady: 'Not listening',
    linuxServiceHint: 'Start T3 Code or run t3 serve in a terminal, then refresh.',
    t3ServiceHintNotReady: 'Open T3 Code to start its local loopback service before pairing.',
    t3CliLabel: 'T3 Code',
    codexLabel: 'Codex',
    versionDetected: (version: string) => (version.startsWith('v') ? version : `v${version}`),
    notDetected: 'Not detected',
    codexMissingHint: 'Install or sign in to Codex in T3 Code before running delegated tasks on this device.',
    frpcLabel: 'Tunnel client',
    frpcAvailable: 'Available',
    frpcUnavailable: 'Not found',
    frpcUnavailableHint: 'Direct loopback and HTTPS links still work. frpc is only required for STCP relay tunnels.',
    boundaryTitle: 'Where work happens',
    boundaryBody:
      'Use T3 Code to choose a project, delegate work, approve actions and revoke incoming access.',
    openT3Button: 'Open T3 Code',
  },
  relay: {
    label: 'Optional relay',
    officialName: 'Hong Kong',
    restore: 'Use Hong Kong',
    officialHint: 'The Hong Kong relay uses your macOS Keychain. Keep the server token private.',
    tokenMissing: 'Owner setup required for STCP',
    tokenSaved: 'Local token file detected',
    setupCommand: 'workcody --setup-hk',
    checkCommand: 'workcody --check-hk',
    setupHint: 'Run in a terminal as your desktop user. Enter the relay token at the hidden prompt, then refresh. This saves a private plaintext file.',
    checkHint: 'Run in a terminal to verify login. This check opens no tunnel.',
    tokenBoundary: 'Use the tunnel secret below. Keep the FRP server token and T3 pairing code separate.',
    copy: 'Copy command',
    copied: 'Copied',
    copyFailed: 'Select the command to copy it manually.',
    notConfigured: 'Not configured',
    configuredValue: (host: string, port: number) => `${host}:${port}`,
    setupButton: 'Set up…',
    editButton: 'Change…',
    cancelButton: 'Cancel',
    saveButton: 'Save Relay',
    savingButton: 'Saving…',
    neededHeading: 'FRP Relay Server',
    neededDescription:
      'Select Hong Kong or enter a custom relay address. A custom relay needs a trusted TLS certificate.',
    summaryPrefix: 'FRP Relay:',
    hostLabel: 'Relay Host',
    hostPlaceholder: 'frp.example.com',
    portLabel: 'Port',
    portPlaceholder: '7000',
    savedNotice: (host: string, port: number) => `Saved relay ${host}:${port}.`,
  },
  connections: {
    outboundHeading: 'Linked Machines',
    outboundDirectionBadge: 'Outbound · This device → Teammate',
    outboundDescription:
      'Your agents can send tasks to these machines. Each direction requires its own link.',
    newLinkButton: 'New Connection',
    linksErrorTitle: 'Could not read linked environments from T3 Code',
    emptyTitle: 'No linked machines yet',
    emptyBody:
      'Pair with a teammate, then send your first task from T3 Code.',
    emptyAction: 'Set Up Connection',
    reachableTrue: 'Reachable',
    reachableFalse: 'Unreachable',
    reachableExpired: 'Expired',
    reachableUnknown: 'Unverified',
    expiredHint: 'Session expired — unlink and pair again with a new one-time code.',
    accessSupervised: 'Supervised · Approval required',
    accessReadOnly: 'Read-only',
    accessUnspecified: 'Access unspecified',
    envIdLabel: 'ID',
    copyId: 'Copy ID',
    copied: 'Copied',
    useInT3: 'Open T3 Code',
    unlinkButton: 'Unlink…',
    checklistHeading: 'Before delegating in T3 Code',
    checklistItems: [
      'Confirm the target machine, project path, and current Git branch/commit or shared folder mount in T3 Code—local uncommitted edits are not synced automatically.',
      'Each link authorizes one direction only (A → B does not grant B → A or A → C).',
      'Stopping an STCP tunnel pauses network forwarding without revoking T3 authorization.',
    ],
  },
  tunnels: {
    heading: 'Active STCP Tunnels',
    subheading:
      'Stopping a tunnel pauses forwarding. T3 permissions stay in place.',
    newTunnelAction: 'Start STCP Tunnel…',
    emptyText: 'No STCP tunnels running on this device.',
    directionSend: 'Send · Local Visitor',
    directionReceive: 'Receive · Host T3',
    statusStarting: 'Starting…',
    statusRunning: 'Running',
    statusFailed: 'Failed',
    visitorEndpointLabel: 'Local visitor URL',
    receiveEndpointLabel: (port: number) => `Forwarding loopback T3 (:${port})`,
    copyUrl: 'Copy URL',
    copiedUrl: 'Copied',
    useForLink: 'Pair with T3',
    stopButton: 'Stop…',
    failedHint: 'Verify relay address, tunnel name, and shared secret, then stop and start again.',
  },
  newLink: {
    heading: 'New Connection',
    subheading: 'Choose which one-way direction you want to authorize.',
    directionGroupLabel: 'Connection direction',
    oneWayNotice:
      'To work both ways, set up a second link and review its permissions separately.',
    sendCardTitle: 'Connect to a Teammate',
    sendCardBadge: 'This device → Teammate',
    sendCardBody: 'Pair with a teammate so T3 Code on this device can delegate tasks to their machine.',
    receiveCardTitle: 'Receive on This device',
    receiveCardBadge: 'Teammate → This device',
    receiveCardBody: 'Expose local T3 if needed, then generate a one-time pairing code in T3 Code.',

    transportLabel: 'Connection method',
    transportDirect: 'Direct T3 URL',
    transportStcp: 'Private STCP Tunnel',
    transportDirectHint:
      'Connect directly via an HTTPS endpoint or an existing local loopback tunnel (http://127.0.0.1:<port>).',
    transportStcpHint:
      'Use the same relay, tunnel name and secret as your teammate.',
    frpcMissingWarning:
      'frpc is not available on this device, so STCP tunnels cannot start here. You can still pair using a direct loopback or HTTPS URL.',

    stcpSendStepTitle: '1. Start Local STCP Visitor Tunnel',
    stcpSendStepBody:
      'Creates a local loopback entry (http://127.0.0.1:<localPort>) connected to your teammate’s STCP tunnel. The STCP secret is separate from T3’s pairing code.',
    existingSendTunnelsLabel: 'Active visitor tunnels on this device:',
    useExistingVisitor: (name: string, url: string) => `Use "${name}" (${url})`,
    tunnelNameLabel: 'STCP Tunnel Name',
    tunnelNameSendPlaceholder: 'teammate-t3',
    tunnelNameReceivePlaceholder: 'my-mac-t3',
    tunnelSecretLabel: 'STCP Shared Secret',
    tunnelSecretPlaceholder: '16+ character private secret',
    secretMemoryNote:
      '16–256 printable ASCII characters (no spaces). Used once to start frpc and cleared immediately; never stored.',
    showSecret: 'Show',
    hideSecret: 'Hide',
    startSendTunnelButton: 'Start Visitor Tunnel',
    startingTunnelButton: 'Starting Tunnel…',
    sendTunnelStartedNotice: (name: string, url: string) =>
      `Visitor tunnel "${name}" started at ${url}. Complete T3 pairing below.`,

    pairStepTitleDirect: 'Complete T3 Pairing',
    pairStepTitleStcp: '2. Complete T3 Pairing',
    targetUrlLabel: 'Teammate T3 URL',
    targetUrlPlaceholder: 'http://127.0.0.1:18400 or https://host.example.com',
    quickPickTunnelLabel: 'Fill from running visitor tunnel:',
    pairingCodeLabel: 'One-Time T3 Pairing Code',
    pairingCodePlaceholder: 'Paste one-time code from teammate',
    pairingCodeHint:
      'Generated by your teammate inside T3 Code or via `t3 pair`. Cleared from memory immediately after linking.',
    accessLabel: 'Access Scope',
    accessSupervisedTitle: 'Supervised',
    accessSupervisedBadge: 'Recommended',
    accessSupervisedBody:
      'Teammate approves file modifications and command execution in T3 Code.',
    accessReadOnlyTitle: 'Read-only',
    accessReadOnlyBody:
      'Inspect files and answer questions without modifying files or running mutating commands.',
    isolationDisclaimer:
      'A project folder sets the working directory. It does not restrict access to other files.',
    submitLinkButton: 'Link Machine',
    submittingLinkButton: 'Linking…',
    linkSuccessNotice: 'Link saved. Review its status before delegating in T3 Code.',

    receiveStep1Title: '1. Check Local T3 Service',
    receiveReadyText: (port: number | null) =>
      port !== null
        ? `Local T3 service is ready on loopback 127.0.0.1:${port}.`
        : 'Local T3 service is running on loopback.',
    receiveNotReadyText:
      'Local T3 service is not ready yet. Open T3 Code so it listens on loopback before your teammate pairs.',
    recheckButton: 'Recheck',

    receiveStep2Title: '2. Choose How Your Teammate Reaches This device',
    receivePathDirect: 'Direct HTTPS / Existing Forward',
    receivePathStcp: 'Private STCP Tunnel (receive)',
    receiveDirectBody:
      'If your teammate can already reach this device over an approved HTTPS endpoint or existing loopback forward, no STCP receive tunnel is needed—continue to Step 3.',
    receiveStcpBody:
      'Forward this local T3 service through a private tunnel. Share the tunnel name and secret privately for this direction only.',
    generateSecretButton: 'Generate Secret',
    copySecretButton: 'Copy Secret',
    copiedSecretButton: 'Copied',
    receiveSecretShareHint:
      '16–256 printable ASCII characters (no spaces). Copy and share the tunnel name and secret privately with your teammate before starting; WorkCody clears the secret immediately after submission.',
    servicePortTarget: (port: number) => `Forwarding verified T3 loopback · 127.0.0.1:${port}`,
    servicePortAwaitingT3: 'Start T3 Code above so WorkCody can verify its local loopback port.',
    startReceiveTunnelButton: 'Start Receive Tunnel',
    receiveTunnelStartedNotice: (name: string) =>
      `Receive tunnel "${name}" started. Share the tunnel details and a T3 pairing code privately with your teammate.`,
    activeReceiveTunnelsLabel: 'Running receive tunnels on this device',

    receiveStep3Title: '3. Generate Pairing Code & Manage Access in T3 Code',
    receiveInstructions: [
      'Open T3 Code on this device (or run `t3 pair` in Terminal) to create a one-time pairing code.',
      'Confirm the permission scope before sharing—prefer Supervised, and remember project selection is not OS filesystem isolation.',
      'Send the one-time pairing code privately to your teammate (separate from any STCP tunnel secret).',
      'Approve incoming work and revoke inbound teammate access at any time inside T3 Code.',
    ],
    cliCommandLabel: 'Terminal pairing command',
    cliPairCommand: 't3 pair',
    copyCommand: 'Copy',
  },
  dialogs: {
    cancel: 'Cancel',
    unlinkTitle: (name: string) => `Unlink "${name}"?`,
    unlinkDescription: (name: string) =>
      `This removes the outbound link (This device → ${name}) from T3 Code on this device. You will need a new one-time pairing code to link to ${name} again.`,
    unlinkFootnote:
      'If the other device is offline, its owner must revoke the session in T3 Code. Tunnels and reverse links are independent.',
    unlinkConfirm: 'Unlink Machine',
    unlinkingConfirm: 'Unlinking…',
    unlinkedNotice: (name: string) => `Removed "${name}" locally. Remote revocation is unconfirmed. Ask its owner to check T3 Code → Sharing & access.`,
    unlinkedAndEndedNotice: (name: string) =>
      `Unlinked "${name}" and ended its remote session.`,

    stopTunnelTitle: (name: string) => `Stop STCP tunnel "${name}"?`,
    stopTunnelDescriptionSend: (localPort: number) =>
      `Closes the local visitor entry http://127.0.0.1:${localPort}. Linked machines using this tunnel will be unreachable until you start the visitor tunnel again.`,
    stopTunnelDescriptionReceive:
      'Stops forwarding this device’s local T3 service to the FRP relay. Teammates connecting through this STCP tunnel will not reach this device while stopped.',
    stopTunnelFootnote:
      'Stopping a tunnel pauses network forwarding only—it does not revoke T3 Code link authorization.',
    stopTunnelConfirm: 'Stop Tunnel',
    stoppingTunnelConfirm: 'Stopping…',
    stoppedTunnelNotice: (name: string) => `Stopped STCP tunnel "${name}".`,
  },
  validation: {
    urlRequired: 'Enter your teammate’s T3 URL.',
    urlInvalidSyntax: 'Enter a valid URL including http://127.0.0.1:<port> or https://.',
    urlUnsupportedProtocol:
      'T3 links require https:// or a local loopback URL (http://127.0.0.1:<port> or http://localhost:<port>).',
    urlHasPathOrToken:
      'Enter only the base address (for example, http://127.0.0.1:18400 or https://host.example.com) without a path, query, or pairing token.',
    pairingCodeRequired: 'Enter the one-time pairing code from your teammate.',
    pairingCodeInvalid:
      'Paste only the one-time pairing code (printable ASCII without spaces, /, ?, or #).',
    relayRequired: 'Configure and save an FRP relay server before starting an STCP tunnel.',
    relayHostRequired: 'Enter the FRP relay hostname or IP address.',
    relayHostHasSchemeOrPort: 'Enter only the hostname or IP (without http:// or :port).',
    relayPortInvalid: 'Enter a valid TCP port between 1 and 65535.',
    tunnelNameRequired: 'Enter an STCP tunnel name.',
    tunnelNameInvalid: 'Use only letters, numbers, hyphens (-), underscores (_), or dots (.).',
    tunnelSecretRequired: 'Enter the shared STCP secret.',
    tunnelSecretInvalid:
      'Use 16–256 printable ASCII characters without spaces or "{{".',
    t3ServiceRequiredForReceive:
      'Start T3 Code on this device so its local loopback service is ready before starting a receive tunnel.',
  },
  errors: {
    genericActionFailed: 'The operation could not be completed.',
    openT3Failed: 'Could not open T3 Code.',
    saveRelayFailed: 'Could not save relay configuration.',
    startTunnelFailed: 'Could not start STCP tunnel.',
    stopTunnelFailed: 'Could not stop STCP tunnel.',
    linkFailed: 'Could not complete T3 pairing.',
    unlinkFailed: 'Could not unlink environment.',
  },
}

export type Strings = typeof enStrings

export const strings: Strings = enStrings
