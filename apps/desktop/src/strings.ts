export const enStrings = {
  app: {
    name: 'WorkCody',
    subtitle: 'Private STCP connections for T3 Code',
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
    current: 'WorkCody is up to date.',
    latest: (version: string) => `No newer release. Latest on GitHub · v${version}`,
    available: 'Update Available',
    notes: 'Release notes',
    noNotes: 'No release notes were provided.',
    failed: 'Could not check for updates. Try again later.',
    openFailed: 'Could not open GitHub Releases.',
  },
  toolbar: {
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    refreshShortcutTitle: (linux: boolean) =>
      linux ? 'Refresh local status (Ctrl+R)' : 'Refresh local status (⌘R)',
    openT3: 'Open T3 Code',
    openT3Title: (linux: boolean) =>
      linux ? 'Open the local T3 service in your browser' : 'Launch or focus T3 Code',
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
    codexMissingHint:
      'Install or sign in to Codex in T3 Code before running delegated tasks on this device.',
    frpcLabel: 'Tunnel client',
    frpcAvailable: 'Available',
    frpcUnavailable: 'Not found',
    frpcUnavailableHint:
      'Reinstall WorkCody with its packaged frpc helper before starting STCP tunnels.',
    boundaryTitle: 'Where work happens',
    boundaryBody:
      'Use T3 Code to choose a project, delegate work, approve actions and revoke incoming access.',
    openT3Button: 'Open T3 Code',
  },
  relay: {
    label: 'Relay server',
    officialGroup: 'Official Servers',
    myServersGroup: 'My Servers',
    officialName: 'Hong Kong',
    legacyName: 'Legacy Hong Kong',
    addCustomButton: 'Add Custom Server',
    continueAsGuest: 'Continue as Guest',
    claimingGuest: 'Claiming Guest Access…',
    renewAccess: 'Renew Access',
    renewingGuest: 'Renewing…',
    refreshGuest: 'Refresh Status',
    refreshingGuest: 'Checking…',
    guestTrialIntro:
      'Includes 6 hours of official Hong Kong STCP relay access, plus up to 3 manual renewals (+6 hours each, 24 hours total). Your timer starts only when you click Continue as Guest.',
    guestExpiredFinalTitle: 'Guest Access Expired',
    guestExpiredFinalBody:
      'Your 24-hour Hong Kong guest trial has ended. Select or add a self-hosted STCP server in My Servers to continue.',
    guestExpiredRenewableBody: (left: number) =>
      `Guest session expired. You have ${left} manual ${left === 1 ? 'renewal' : 'renewals'} left (+6 hours from now). Renew access, then reconnect your saved tunnels.`,
    guestRevokedTitle: 'Guest Access Revoked',
    guestRevokedBody:
      'This official relay credential is no longer valid. Refresh status or switch to a custom server in My Servers.',
    guestBannedTitle: 'Official Relay Restricted',
    guestBannedBody:
      'Official relay access is restricted for this identity. You can still connect using your own server in My Servers.',
    notConfigured: 'Not configured',
    configuredValue: (host: string, port: number) => `${host}:${port}`,
    customNameLabel: 'Server Name',
    customNamePlaceholder: 'Team Relay',
    hostLabel: 'Relay Host',
    hostPlaceholder: 'frp.example.com',
    portLabel: 'Port',
    portPlaceholder: '7000',
    cancelButton: 'Cancel',
    saveButton: 'Save Server',
    savingButton: 'Saving…',
    savedNotice: (name: string) => `Selected relay server "${name}".`,
  },
  connections: {
    heading: 'Collaborating Devices',
    description:
      'Grouped by verified STCP connection ID on each relay. Review, retry or stop each direction independently.',
    newLinkButton: 'New Connection',
    linksErrorTitle: 'Could not read linked environments from T3 Code',
    emptyTitle: 'No connections yet',
    emptyBody:
      'Create an invitation or paste one from a teammate to connect over a private STCP tunnel.',
    emptyAction: 'Set Up Connection',
    reachableTrue: 'Verified',
    reachableFalse: 'Unreachable',
    reachableExpired: 'Expired',
    reachableUnknown: 'Unverified',
    expiredHint: 'T3 link expired — unlink or pair again with a fresh one-time code.',
    accessSupervised: 'Supervised · Approval required',
    accessReadOnly: 'Read-only',
    accessUnspecified: 'Access unspecified',
    inboundUnverified: 'Unverified · Managed in T3 Code',
    envIdLabel: 'ID',
    copyId: 'Copy ID',
    copied: 'Copied',
    useInT3: 'Open T3 Code',
    unlinkButton: 'Unlink…',
    checklistHeading: 'Before delegating in T3 Code',
    checklistItems: [
      'Confirm the target device, project path, and current branch or shared folder in T3 Code—local uncommitted edits are not synced automatically.',
      'Each T3 link authorizes one direction only (A → B does not grant B → A).',
      'Stopping an STCP tunnel, forgetting a shortcut, and unlinking in T3 Code are independent actions.',
    ],
  },
  tunnels: {
    directionSend: 'Send Tasks',
    directionReceive: 'Receive Tasks',
    statusStarting: 'Starting…',
    statusRunning: 'Running',
    statusReconnecting: 'Reconnecting',
    statusFailed: 'Failed',
    statusStopped: 'Stopped',
    useForLink: 'Pair with T3',
    verifyTarget: 'Verify Target',
    verifyingTarget: 'Verifying…',
    stopButton: 'Stop…',
    failedHint:
      'Check relay authorization, tunnel ID, local port, and shared secret, then reconnect.',
  },
  newLink: {
    heading: 'New Connection',
    subheading: 'Create a private STCP invitation or join one from your teammate.',
    createEntryTitle: 'Create Connection',
    createEntryBody: 'Choose direction and relay, create a private invitation, and share it.',
    joinEntryTitle: 'Join Connection',
    joinEntryBody: 'Paste an invitation, verify the server and exposed service, then connect.',

    modeGroupLabel: 'Collaboration direction',
    sendModeTitle: 'Send Tasks',
    sendModeBadge: 'This device → Teammate',
    sendModeBody: 'Delegate tasks from T3 Code on this device to your teammate.',
    receiveModeTitle: 'Receive Tasks',
    receiveModeBadge: 'Teammate → This device',
    receiveModeBody: 'Forward verified local T3 so your teammate can send tasks here.',
    twoWayModeTitle: 'Two-way Teamwork',
    twoWayModeBadge: 'This device ↔ Teammate',
    twoWayModeBody:
      'One invitation sets up two independent tunnels. Confirm T3 permissions per direction.',

    displayNameLabel: 'Display Name (Optional)',
    displayNamePlaceholder: 'Teammate MacBook or Ubuntu Box',
    displayNameHint:
      'Saved locally as a note on this device only. Duplicate names are allowed and never included in invitations.',

    createInvitationButton: 'Create Invitation',
    creatingInvitationButton: 'Starting STCP Tunnel…',
    copyInvitationButton: 'Copy Invitation',
    copiedInvitationButton: 'Invitation Copied',
    pasteInvitationLabel: 'Connection Invitation',
    pasteInvitationPlaceholder: 'Paste wc1.… invitation from your teammate',
    pasteClipboardButton: 'Paste Invitation',
    joinConfirmButton: 'Join Connection',
    joiningButton: 'Joining & Starting Tunnels…',

    invitationPrivacyWarning:
      'Share only over a private channel. Anyone with valid access to this relay who holds this invitation can reach the exposed STCP tunnel. Never contains relay tokens or T3 pairing codes.',

    frpcMissingWarning:
      'frpc is not available on this device, so STCP tunnels cannot start here. Reinstall WorkCody with its packaged tunnel helper.',

    pairingCodeLabel: 'One-Time T3 Pairing Code',
    pairingCodePlaceholder: 'Paste one-time code from teammate',
    pairingCodeHint:
      'Generated by the task receiver inside T3 Code or via `t3 pair`. Used once over the verified local tunnel and cleared immediately.',
    showSecret: 'Show',
    hideSecret: 'Hide',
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
    submitLinkButton: 'Link Device',
    submittingLinkButton: 'Linking…',
    linkSuccessNotice: 'T3 Link established over verified STCP tunnel.',

    receiveReadyText: (port: number | null) =>
      port !== null
        ? `Local T3 service is listening on loopback 127.0.0.1:${port}.`
        : 'Local T3 service is running on loopback.',
    receiveNotReadyText:
      'Local T3 service is not listening yet. Open T3 Code so WorkCody can verify its loopback port.',
    recheckButton: 'Recheck',

    receiveInstructions: [
      'Open T3 Code on this device (or run `t3 pair` in a terminal) to generate a one-time pairing code.',
      'Review the permission scope first—prefer Supervised, and note project selection is not OS filesystem isolation.',
      'Send the one-time pairing code privately to your teammate (separate from the connection invitation).',
      'Approve incoming tasks and revoke inbound access anytime in T3 Code → Sharing & access.',
    ],
    cliCommandLabel: 'Terminal pairing command',
    cliPairCommand: 't3 pair',
    copyCommand: 'Copy',
  },
  dialogs: {
    cancel: 'Cancel',
    unlinkTitle: (name: string) => `Unlink "${name}"?`,
    unlinkDescription: (name: string) =>
      `Removes the outbound T3 link (This device → ${name}) on this device. You will need a new one-time pairing code to delegate to ${name} again.`,
    unlinkFootnote:
      'If the peer device is offline, its owner should also revoke inbound access in T3 Code. STCP tunnels and reverse links stay unchanged.',
    unlinkConfirm: 'Unlink Device',
    unlinkingConfirm: 'Unlinking…',
    unlinkedNotice: (name: string) =>
      `Removed "${name}" locally. Remote revocation is unconfirmed—ask its owner to check T3 Code → Sharing & access.`,
    unlinkedAndEndedNotice: (name: string) =>
      `Unlinked "${name}" and ended its remote session.`,

    stopTunnelTitle: (name: string) => `Stop STCP tunnel "${name}"?`,
    stopTunnelDescriptionSend: (localPort: number) =>
      `Closes local STCP visitor port 127.0.0.1:${localPort}. Outbound tasks using this tunnel pause until you reconnect.`,
    stopTunnelDescriptionReceive:
      'Stops forwarding this device’s local T3 service to the relay. Teammates cannot reach this device through this tunnel while stopped.',
    stopTunnelFootnote:
      'Stopping a tunnel pauses network forwarding only—saved shortcuts and T3 permissions remain intact.',
    stopTunnelConfirm: 'Stop Tunnel',
    stoppingTunnelConfirm: 'Stopping…',
    stoppedTunnelNotice: (name: string) => `Stopped STCP tunnel "${name}".`,
  },
  validation: {
    pairingCodeRequired: 'Enter the one-time pairing code from your teammate.',
    pairingCodeInvalid:
      'Paste only the one-time pairing code (printable ASCII without spaces, /, ?, or #).',
    relayRequired: 'Select a relay server before starting an STCP tunnel.',
    relayHostRequired: 'Enter the relay server hostname or IP address.',
    relayHostHasSchemeOrPort: 'Enter only the hostname or IP (without https:// or :port).',
    relayPortInvalid: 'Enter a valid TCP port between 1 and 65535.',
    tunnelNameRequired: 'Enter an STCP tunnel name.',
    tunnelNameInvalid: 'Use only letters, numbers, hyphens (-), underscores (_), or dots (.).',
    tunnelSecretRequired: 'Paste the invitation or enter the STCP shared secret.',
    tunnelSecretInvalid:
      'Use 16–256 printable ASCII characters without spaces or "{{".',
    t3ServiceRequiredForReceive:
      'Start T3 Code on this device so its local loopback service is ready before starting a Receive tunnel.',
    verifyTargetRequired:
      'Verify the teammate’s T3 environment over this running Send tunnel before linking.',
  },
  errors: {
    genericActionFailed: 'The operation could not be completed.',
    openT3Failed: 'Could not open T3 Code.',
    saveRelayFailed: 'Could not save relay server.',
    guestAccessFailed: 'Could not update Hong Kong Guest Access.',
    verifyTunnelFailed: 'Could not verify the peer T3 service over this tunnel.',
    startTunnelFailed: 'Could not start STCP tunnel.',
    stopTunnelFailed: 'Could not stop STCP tunnel.',
    linkFailed: 'Could not complete T3 pairing.',
    unlinkFailed: 'Could not unlink environment.',
  },
}

export type Strings = typeof enStrings

export const strings: Strings = enStrings
