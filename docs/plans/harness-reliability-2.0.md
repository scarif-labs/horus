# Horus 2.0 harness reliability plan

The [incident review](../maintainers/harness-exits.md) separates 55 exits from 105 installation reports. The goal is to make launches recoverable, preserve useful evidence across reattachment, and stop treating every unsuccessful CLI invocation as a crash.

## Implementation order and acceptance

| Order | Workstream and dependency | Pass criteria | Release blocker |
| --- | --- | --- | --- |
| 1 | Exit classification and recovery, based on the issue inventory | Replay representative trust, authentication, network, configuration, interrupt, kill and fault exits. Check that stale text cannot override a real signal and that unknown and ambiguous cases still offer reporting. Verify that auth and folder guidance leaves credentials and trust choices to the user. | A genuine or unknown failure becomes unreportable, a recovery action bypasses user choice, or a report exports terminal contents. |
| 2 | Guest launch, using the existing PRoot identity switch and Claude launcher | On Alpine and Debian, verify UID, GID, supplemental groups, home and workspace access for the three agent users. Exercise Debian on API 27 locally and through SSH. Change a setting that restarts Claude while a second Claude session is active. Verify that Horus leaves live sockets intact. | Wrong identity or workspace access, a failing API 27 user switch, or a reproduced default Claude socket collision. |
| 3 | Agent installation and recovery, based on the historically exercised ARM64 packages and installer diagnostics | Validate the native binary and exact version before switching launchers. Exercise cold install, offline reuse, repair, a live interrupted update, and rollback with state sentinels. Cover Horus tiles and shell or SSH entry points on both distributions. | An unavailable package, failed validation or interrupted update replaces a working installation, destroys retained state or prevents the expected recovery. |
| 4 | Launch and exit diagnostics, using the phase and version emitted by the launcher and installer | Reattach during provisioning and after exit. Verify that download, user switch and running-session exits retain their phase with bounded diagnostic data. Exercise cancellation, timeout, native signals, failed wait status and a measured memory-pressure case. | Losing the phase changes an install failure into an agent crash, or sharing a report leaks raw terminal output. |
| 5 | Release validation, after the other workstreams have host and device coverage | Use the isolated check package for all six ARM64 API/distribution pairs and review the broader interactive device evidence. Verify the six successful records refer to the exact candidate sources before tagging. | Missing, failed, skipped or stale matrix rows, unresolved compatibility failures, or incomplete release-mode acceptance. |

## Implementation

- One TypeScript policy classifies agent exits using the status, phase and final diagnostic. An observed signal takes precedence over screen text. Explicit trust refusal offers folder guidance and the visible prompt alone remains reportable. Exit 137 alone indicates a possible kill. Memory summaries describe the observed peak and available memory. Reports include allowlisted metadata and keep the last screen on the device.
- Native session records retain the launch phase, the agent version, the distribution, and the process and installer command statuses when available. Retained diagnostics are available after reattachment. Terminal and onboarding installation failures use bounded diagnostic summaries.
- The Debian launcher clears emulated groups and verifies the expected IDs before entering the session. Claude selects its own socket for default local and SSH launches. Explicit socket arguments remain supported. On Android kernels where Claude disables cross-session messaging, Horus uses the upstream default behavior. The historical live-socket error offers a fresh launch.
- New or repaired installations use Codex **0.164.0**, Claude Code **2.1.310** and OpenCode **1.19.4**. The pins come from the historical Alpine and Debian ARM64 install and version checks in [the 1.1.1 package-lock report](../testing/package-lock-followups-1.1.1.md). The installer checks the staged ARM64 executable and its reported version before switching launchers. Existing working versions can be reused, and user-managed newer versions are protected from replacement by an older pin. The Claude download also uses the checksum for its pinned libc build.

The installer work carries forward the applicable fixes proposed in PR #377. Foreground failures retain the real process signal. Debian's upstream npm setup records bounded command diagnostics and includes the underlying Node fetch error code. npm and libuv use lower provisioning concurrency. Terminal and onboarding recognize safe summaries for DNS, TLS, storage, package or integrity failures, background-start rejection and an HTML installer response. Exit wording distinguishes measured memory pressure from an unexplained forced stop. [PR #377](https://github.com/scarif-labs/horus/pull/377)

## Verification and release acceptance

- Host tests exercise representative diagnostics grouped across the 55 issues, conflicting status and stale text, phase-marker parsing and report privacy. They cover policy and protocol behavior with fixtures.
- The [ARM64 release matrix](../maintainers/ci-and-releases.md#release-acceptance-on-arm64) runs Alpine and Debian on API 27, 33 and 36. It provisions real pinned packages, checks the selected identity, verifies launch and concurrent version probes, and checks that user-state sentinels survive replacement. It creates a partial staging directory to represent an interrupted install and changes a launcher receipt to exercise replacement and rollback against the same pinned executable. These simulations leave live mid-download interruption and rollback across two actual upstream versions for separate checks.
- The API 27 Debian identity-only probe isolates the user-switch regression from network-dependent installs. It supplements the matrix. SSH from a paired computer, old-app upgrades, authenticated agent workflows, Claude's settings-triggered restart with concurrent sessions, and measured memory-pressure exits need separate acceptance. A host or instrumentation build leaves device acceptance pending.
- The terminal boundary scan still enforces the same import rules. Desktop providers supply the frame offset, title-bar action registration and themed agent-logo tint through a small terminal context. Terminal components consume those values without importing desktop or screen modules.

### Candidate validation

- **Host:** 652 Jest tests passed on Node 24.19.0. Android JVM results were 397 passed and three skipped. The native socket, exit-status and hardlink checks passed, and the unsigned ARM64 release APK passed the build verifier.
- **Android API 36, physical ARM64 phone:** the full Alpine and Debian harness suites passed.
- **Android API 33, ARM64 emulator:** the full Alpine and Debian harness suites passed.
- **Android API 27, ARM64 emulator:** the local Alpine and Debian identity probes passed, as did the Debian loopback SSH identity probe. The Debian checks covered the user switch and verified that the guest saw the same workspace filesystem device ID as Android. On both distributions, the full suites completed the Codex and OpenCode checks before reaching Claude Code. Claude’s cold download failed in the initial and retry runs with DNS, connection or transfer timeouts while contacting the upstream download host. Both API 27 matrix rows remain release blockers.

These results apply to the candidate committed as `9e7904e`. The later wallpaper source and assets change the release fingerprint, so the updated candidate needs fresh results for all six matrix rows.

[Harness matrix records](../verification/harness/2.0.0/)

## Recovery and rollout

Run maintenance from a Horus Linux shell or SSH session with access to the agent home used by the affected session. Close the affected session first. To repair Codex by staging and validating the pinned package, run

```sh
/usr/local/lib/horus/install-agent codex --horus-reinstall
```

If the existing validated launcher already uses identical bytes, Horus can keep it. For a regression after a replacement, restore the last retained validated launcher with

```sh
/usr/local/lib/horus/install-agent codex --horus-rollback
```

Use `claude` or `opencode` in place of `codex` for the other agents. Rollback reports when the affected home lacks a validated previous launcher. Projects, history, sign-in and trust state stay in their existing locations. When an upstream package is unavailable, keep the working generation and retry after the source recovers.

Use isolated test homes for version changes. Measure controlled launch attempts, successful starts and unexpected exits separately from ticket volumes.
