# Managing the AI agent runtime

ColTex's system administrator manages the AI engine in **AI services → Pi runtime**. The server image includes only Pi 1.2.0. It works offline without a verification key. Other versions require a trusted public key and a signed release channel. Automatic updates are off by default. The web page cannot change the key, registry or package URL.

## Switching versions

Opening **Pi runtime** reads only the server’s local state. Select **Check for updates** to refresh the signed list without installing anything. On restart, the server verifies the saved list again. Administrators can switch the whole instance to any listed version. ColTex downloads missing packages only after confirmation.

Use **Manage versions** to search by version number and review model changes. Confirm the switch to follow the download in the same dialog. You can close it and reopen it with **View progress**.

Pi 1.11.0 and 1.12.0 are available on demand once published in the signed index. Selecting a version loads only its public model catalog. Review changes by provider before confirming. This comparison excludes custom endpoints and does not contact providers or check account access. A missing Auto routing model blocks the switch.

The selected version survives restarts and ColTex upgrades. After a successful switch, the server discards the old package. You can always return to Pi 1.2.0 offline. Switching back to another release downloads it again.

If a future ColTex upgrade replaces a bundled version you explicitly selected, the updater may need to download that exact signed release. If it is unavailable, ColTex uses the new image’s default and pauses automatic Pi updates.

Switching Pi versions keeps your saved Agent chats. If a model is no longer available, choose another one to continue the conversation.

## Update availability

The version shown on npm can be newer than the update available to your server.
ColTex checks for new releases weekly. Both Pi packages must be at least 24 hours old and pass compatibility tests before publication. Your instance checks the signed channel independently.
The server needs access to GHCR and its download servers for external updates. The official server images include the verification key. No package manager or Docker socket is required. See [Pi runtime distribution](../develop/pi-distribution.md) for the publishing process.

## Instance lifecycle

Enabling automatic updates schedules a first check after five seconds. On
restart, a previously enabled instance checks after one minute. Subsequent
checks run every 12 hours after completion. Automatic updates install only newer compatible
versions. Both manual and automatic external installs verify the
signature, archive length and digest, then start an isolated worker and
run an offline health check with a simulated response before switching.
An existing worker drains in-flight requests. Failed candidates leave the existing engine in place. Selecting an older release or the bundled version disables automatic updates.

Deployment state, the signed list and the active external archive live in
`DATA_DIR/cache/pi`, outside project backups. The server listens before
restoring the saved runtime. It discards scratch files and re-verifies the
archive on restart. If restore fails or the active worker exits unexpectedly,
ColTex uses the bundled version and pauses automatic updates. To force a
return to the default, stop the server, move `DATA_DIR/cache/pi/state.json`
aside and restart. Do not delete project data.
