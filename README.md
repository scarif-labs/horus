<div align="center">

<img src="docs/readme/banner.png" width="880" alt="Horus">

**Claude Code, Codex, and OpenCode in a Linux terminal on Android.**

No root. No Termux. Open source.

<a href="https://f-droid.org/packages/com.scariflabs.horus/"><img src="https://fdroid.gitlab.io/artwork/badge/get-it-on.png" height="72" alt="Get it on F-Droid"></a>
<a href="https://github.com/scarif-labs/horus/releases/latest"><img src="docs/readme/get-apk-on-github.png" height="72" alt="Get the APK on GitHub"></a>

[![F-Droid version](https://img.shields.io/f-droid/v/com.scariflabs.horus?label=F-Droid&color=80EB12&labelColor=0b0f0e)](https://f-droid.org/packages/com.scariflabs.horus/)
[![GitHub release](https://img.shields.io/github/v/release/scarif-labs/horus?filter=v*&label=APK&color=80EB12&labelColor=0b0f0e)](https://github.com/scarif-labs/horus/releases/latest)
[![Android 7.0+ on ARM64](https://img.shields.io/badge/Android-7.0%2B%20·%20arm64-80EB12?labelColor=0b0f0e)](https://f-droid.org/packages/com.scariflabs.horus/)
[![MIT license](https://img.shields.io/badge/license-MIT-80EB12?labelColor=0b0f0e)](LICENSE)

[Website](https://scariflabs.com/horus) · [Beginner’s guide](https://scariflabs.com/horus/docs) · [CLI](cli/README.md) · [Issues](https://github.com/scarif-labs/horus/issues) · [Discussions](https://github.com/scarif-labs/horus/discussions)

</div>

Horus gives you a Linux workspace on your Android phone. You can type commands, work on your project files, and open AI coding assistants from the app’s home screen.

This guide covers Horus 2.0. Use the download links above to get the app.

<p align="center"><img src="docs/screenshots/desktop-2.0.png" width="320" alt="Horus 2.0 desktop with device widgets, a running terminal, and the dock"></p>

## Install

1. Get Horus from [F-Droid](https://f-droid.org/packages/com.scariflabs.horus/) or [GitHub Releases](https://github.com/scarif-labs/horus/releases/latest), which mirrors the F-Droid-signed APK.
2. On your first launch, choose Alpine or Debian and set up your local account. Horus downloads and verifies the Linux root filesystem.
3. Open the **Bare terminal**, or choose Claude Code, Codex, or OpenCode and select a project. Each agent installs on first use. Sign in inside the agent if required.

You need an ARM64 (`arm64-v8a`) device running Android 7.0 or newer, and internet access for the first Linux, tool, and agent downloads.

## What’s new in 2.0

- **Desktop and settings.** Launch tools from the dock, minimize and reopen windows, and return to recently used project folders. Settings bring together Linux accounts, themes, wallpapers that fit the window shape, and memory controls. Create a project, clone a Git URL, or connect GitHub to pick one of your repositories.
- **Terminal and keyboard.** The native terminal uses libghostty-vt. Pinch to zoom, long-press to select text, and use **Find** to search scrollback. **COPY** opens a selectable text view. Use a physical keyboard or the on-screen key bar for Esc, Tab, arrows, Ctrl, and Alt. Tap Ctrl or Alt for one key, or double-tap to lock it.
- **Memory and session recovery.** Running sessions use a separate Android service and can stay active when you leave the desktop. Set a memory mode and the number of simultaneous sessions in Settings. Memory mode affects scrollback capacity. When memory or session slots are tight, App Nap can stop an eligible idle, minimized Claude Code or OpenCode session. Reopen its window to start a fresh process in the saved folder and continue the agent’s conversation when available.
- **Agent installs and recovery.** New installs use pinned versions. Horus checks the downloaded executable and its version before switching launchers, and can restore a retained installation after a bad replacement. Errors such as an expired login or a folder trust refusal explain what to do next. Prefilled reports keep terminal contents off the link.

<details>
<summary>Earlier screenshots</summary>

Examples from the 1.x interface.

<img src="docs/screenshots/launcher.png" width="170" alt="Earlier Horus home screen">
<img src="docs/screenshots/claude.png" width="170" alt="Claude Code in the earlier Horus terminal">
<img src="docs/screenshots/codex.png" width="170" alt="Codex in the earlier Horus terminal">
<img src="docs/screenshots/ffmpeg.png" width="170" alt="ffmpeg in the earlier Horus terminal">

</details>

## Linux and agent tools

Agents launched from the desktop run as separate guest users with their own homes. Agents in the same Linux account share `/workspace/projects`. Horus installs common packages as needed. In the Bare terminal, use `sudo apk add` on Alpine or `sudo apt install` on Debian to add more. The app’s file browser previews project files and can copy folders to Downloads.

For agent repair, use a Horus shell with access to the same agent home and run `/usr/local/lib/horus/install-agent <agent> --horus-reinstall`. To return to a retained version after a bad replacement, use `--horus-rollback`. Replace `<agent>` with `claude`, `codex`, or `opencode`. The change takes effect on the next launch. Rollback switches the executable launcher and leaves project files, history, and sign-in data in place.

## Use it from your computer

Optional USB access gives you SSH, file sync, and port forwarding. With Node.js, `adb`, and OpenSSH installed on your computer, enable USB debugging on the phone and run:

```sh
npm install -g horus-cli
horus pair
horus ssh
```

Pairing requires your Horus password. SSH listens on the phone’s loopback interface and accepts keys from paired computers. You can turn remote access off or revoke a key in Settings. [CLI setup and commands](cli/README.md)

## Privacy and security

The app lock protects access to the desktop. Provider sign-in happens inside each agent. When you choose to report an exit, Horus prefills the issue with bounded diagnostics such as versions, launch phase and exit status. The last terminal screen stays on the phone unless you share it.

Android’s app sandbox is the security boundary. Guest users share the workspace through PRoot’s emulated user IDs. Horus runs Codex with `--sandbox danger-full-access` because Codex’s Linux sandbox is unavailable under PRoot. Codex still applies its configured approval policy. Give agents access only to code and folders you trust.

Remote access is off by default. Paired computers reach the phone’s loopback port over `adb forward`. Apps on the phone can also reach loopback, so SSH authentication depends on the paired key. [Security policy](.github/SECURITY.md)

<a id="for-developers"></a>

## For developers

<details>
<summary><strong>How Horus works</strong></summary>

```text
React Native desktop, settings, and terminal UI
  │  TerminalRuntime TurboModule and native canvas/input views
  ▼
Kotlin terminal runtime
  ├─ DistroStore                 downloads, verifies, and unpacks Linux
  ├─ NativeTerminalEngine        libghostty-vt parser and scrollback
  ├─ TerminalCanvasView          draws the terminal and handles touch selection
  └─ TerminalSessionService      owns PTY sessions in the :terminal process
       │
       ▼
     JNI PTY helper → PRoot → Alpine or Debian → zsh and coding agents
```

</details>

<details>
<summary><strong>Build and sign an APK</strong></summary>

Use [Node.js 24.19.0](.node-version), JDK 17, Zig 0.17.0, and the Android SDK with `platforms;android-37.0`, build-tools 37.0.0, NDK 27.1.12297006, and CMake 3.22.1. Set `JAVA_HOME` and `ANDROID_HOME`, accept the SDK licenses, and make Zig available on `PATH`. The native builds also use Bash, Git, Make, a C compiler, and standard download and archive tools.

```sh
git clone --recurse-submodules https://github.com/scarif-labs/horus.git
cd horus
npm ci
npm run build:android:debug
```

For an existing clone, run `git submodule update --init --recursive` first. The debug APK at `android/app/build/outputs/apk/debug/app-debug.apk` includes the JavaScript bundle and uses the development startup flow. To build a debug APK that can be installed alongside the F-Droid app, run `./gradlew -PhorusHarnessCheck :app:assembleDebug` from `android/`.

`npm run build:android:release` builds the release variant with onboarding and the lock screen. It produces an unsigned APK unless you configure a local signing key. For example, set these properties in your private `~/.gradle/gradle.properties`.

```properties
horus.releaseStoreFile=/path/to/release.keystore
horus.releaseStorePassword=...
horus.releaseKeyAlias=...
horus.releaseKeyPassword=...
```

</details>

<details>
<summary><strong>Tests and release checks</strong></summary>

```sh
node scripts/ci/check-version.js
npm run typecheck
npm run lint
npm run scan:terminal-boundary
npm run test:unit
npm run test:kotlin
bash scripts/native/test-unix-socket-translation.sh
```

The harness release check runs the Alpine and Debian suites in the isolated test package on a specified ARM64 target. Use `node scripts/ci/harness-release.js run "$SERIAL"` on a test device and follow the documented acceptance checks. [CI and release guide](docs/maintainers/ci-and-releases.md) · [ARM64 device testing](docs/testing/android-arm64-validation.md)

</details>

<details>
<summary><strong>Android permissions</strong></summary>

| Permission | Used for |
| --- | --- |
| `INTERNET`, `ACCESS_NETWORK_STATE` | Download Linux, packages and agents, and show network status |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE` | Run terminal sessions in the separate `:terminal` process |
| `POST_NOTIFICATIONS` | Show running sessions and alerts when an agent needs input |
| `WAKE_LOCK` | Keep the CPU awake while sessions are working |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Let users keep long-running sessions active under Android’s battery policies |
| `VIBRATE` | Provide haptic feedback on controls and terminal selection |
| `WRITE_EXTERNAL_STORAGE` (API 28 and below) | Copy files to Downloads on Android 7–9 |

</details>

<details>
<summary><strong>F-Droid distribution and build provenance</strong></summary>

| | |
| --- | --- |
| App ID | `com.scariflabs.horus` |
| Release tags | `vX.Y.Z` |
| Version name and code | [Android app build file](android/app/build.gradle) |
| Store metadata | [Fastlane descriptions, screenshots and changelogs](fastlane/metadata/android/en-US/) |
| Production ABI | `arm64-v8a` |
| Minimum, target and compile SDK | 24, 36 and 37 |

The [published F-Droid recipe](https://gitlab.com/fdroid/fdroiddata/-/blob/master/metadata/com.scariflabs.horus.yml) describes the store build. GitHub mirrors the F-Droid-signed APK when available. Review the candidate’s toolchain, source mapping and signed artifacts when publishing a new version. [Release and signature verification](docs/maintainers/ci-and-releases.md)

- **NonFreeNet.** Horus downloads the Linux rootfs, packages and agents from their publishers. Some agents require a provider account.
- **NonFreeAdd.** Claude Code is a proprietary optional download. Codex, OpenCode, and the Linux shell are open source.
- **Native build.** Gradle builds PRoot and libandroid-shmem from pinned submodules, talloc from vendored source, and the PTY helper via the Android NDK. The runtime checks the installed PRoot binaries against the generated SHA-256 manifest. [PRoot build script](scripts/native/build-proot-runtime.sh) · [PRoot patches](native/patches/) · [PTY source](android/app/src/main/cpp/terminal_pty.c)
- **Terminal engine.** The build fetches and verifies the pinned libghostty-vt 1.0.0 source and dependency archives, then compiles them with Zig. [libghostty-vt build script](scripts/native/build-libghostty-vt.sh)
- **Hermes.** Gradle uses the compiler from `node_modules/hermes-compiler` by default. For a source-only build, point the `horus.hermesCommand` Gradle property at a compiler you built. The F-Droid recipe describes its Hermes source build. [Android app build file](android/app/build.gradle)
- **Rootfs downloads.** Horus verifies the selected rootfs before unpacking it. Alpine uses the upstream ARM64 minirootfs and Debian uses the slim ARM64 archive published by this project. [Alpine catalog](android/app/src/main/java/com/scariflabs/horus/terminal/AlpineRootfsCatalog.kt) · [Debian catalog](android/app/src/main/java/com/scariflabs/horus/terminal/RootfsCatalog.kt) · [Debian archive release](https://github.com/scarif-labs/horus/releases/tag/rootfs-debian-13.7-20261005)

</details>

## Community

Ask questions, suggest features, or share what you built in [Discussions](https://github.com/scarif-labs/horus/discussions). File reproducible bugs in [Issues](https://github.com/scarif-labs/horus/issues). See [Contributing](CONTRIBUTING.md) and the [Code of Conduct](.github/CODE_OF_CONDUCT.md).

Horus is [MIT licensed](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the bundled components.

<div align="center">
<sub>𓆣 &nbsp;Made by <a href="https://scariflabs.com">Scarif Labs</a></sub>
</div>
