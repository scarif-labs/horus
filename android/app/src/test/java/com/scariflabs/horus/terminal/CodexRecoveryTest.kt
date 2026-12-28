package com.scariflabs.horus.terminal

import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Runs the production install shell with fake downloads and native version probes. */
class CodexRecoveryTest {
  @get:Rule val temp = TemporaryFolder()
  private val home get() = File(temp.root, "home").apply { mkdirs() }
  private val bin get() = File(temp.root, "bin").apply { mkdirs() }
  private val script get() = HarnessInstall.SCRIPT.replace("/usr/bin/node", hostCommand("node").path)
  private val pin = HarnessInstall.CODEX_VERSION
  private val active get() = File(home, ".local/bin/codex")
  private val packageRoot get() = File(home, ".local/lib/node_modules/@openai/codex")

  private fun hostCommand(name: String): File =
    System.getenv("PATH")!!.split(File.pathSeparator).map { File(it, name) }
      .first { it.isFile && it.canExecute() }

  private fun executable(file: File, text: String) {
    file.parentFile!!.mkdirs()
    file.writeText(text)
    assertTrue(file.setExecutable(true))
  }

  private fun payload(file: File, output: String) {
    val header = ByteArray(20)
    header[0] = 0x7f; header[1] = 0x45; header[2] = 0x4c; header[3] = 0x46
    header[4] = 2; header[5] = 1; header[18] = 0xb7.toByte()
    file.parentFile!!.mkdirs()
    file.writeBytes(header + output.toByteArray())
    assertTrue(file.setExecutable(true))
  }

  private fun codex(root: File, version: String, nested: Boolean): File {
    val platform = if (nested) File(root, "node_modules/@openai/codex-linux-arm64")
      else File(root.parentFile, "codex-linux-arm64")
    root.mkdirs()
    platform.mkdirs()
    File(root, "package.json").writeText("""{"version":"$version","optionalDependencies":{"@openai/codex-linux-arm64":"npm:@openai/codex@$version-linux-arm64"}}""")
    File(platform, "package.json").writeText("""{"version":"$version-linux-arm64"}""")
    return File(platform, "vendor/aarch64-unknown-linux-musl/bin/codex").also { payload(it, "codex-cli $version") }
  }

  private fun fixture() {
    File(home, ".codex").mkdirs()
    File(home, ".codex/auth.json").writeText("credentials")
    File(home, ".codex/config.toml").writeText("configuration")
    File(home, "workspace").mkdirs()
    File(home, "workspace/code").writeText("work")
    File(home, ".claude.json").writeText("folders and sign-in")
    File(home, ".local/share/opencode/storage").apply {
      requireNotNull(parentFile).mkdirs()
      writeText("sessions")
    }
    val py = hostCommand("python3")
    executable(File(bin, "stat"), """
      #!$py
      import os, sys
      info = os.stat(sys.argv[-1])
      print(f"{info.st_size}:{info.st_mtime_ns // 1000000000}:{info.st_ino}:{info.st_dev}")
    """.trimIndent())
    executable(File(bin, "flock"), """
      #!$py
      import fcntl, sys
      fcntl.flock(int(sys.argv[-1]), fcntl.LOCK_EX)
    """.trimIndent())
    executable(File(bin, "timeout"), """
      #!/bin/sh
      if [ "${'$'}{PROBE_TIMEOUT:-0}" = 1 ]; then exit 124; fi
      shift 3
      [ "${'$'}2" = --version ] || exit 99
      printf '%s\n' "${'$'}1" >> "${'$'}HOME/probe.log"
      if [ "${'$'}{PROBE_BAD_VERSION:-0}" = 1 ]; then printf '0.0.0\n'; exit 0; fi
      tail -c +21 "${'$'}1"
    """.trimIndent())
    val mv = hostCommand("mv")
    executable(File(bin, "mv"), """
      #!/bin/sh
      if [ "${'$'}{PAUSE_BEFORE_PUBLICATION:-0}" = 1 ] && [ "${'$'}3" = "${'$'}HOME/.local/bin/codex" ]; then
        kill -KILL "${'$'}PPID"
        exit 137
      fi
      exec '$mv' "${'$'}@"
    """.trimIndent())
    executable(File(bin, "npm"), """
      #!/bin/sh
      set -eu
      printf '%s\n' "${'$'}*" >> "${'$'}HOME/npm.log"
      case "${'$'}{NPM_FAIL:-0}" in 0) ;; *) exit "${'$'}NPM_FAIL" ;; esac
      prefix=
      while [ "${'$'}#" -gt 0 ]; do
        if [ "${'$'}1" = --prefix ]; then shift; prefix=${'$'}1; fi
        last=${'$'}1; shift
      done
      if [ -n "${'$'}{PAUSE_DOWNLOAD:-}" ]; then
        printf 'partial' > "${'$'}prefix/partial"
        kill -KILL "${'$'}PPID"
        exit 137
      fi
      if [ -n "${'$'}{NPM_TRANSIENT:-}" ]; then
        if [ "${'$'}NPM_TRANSIENT" = always ] || [ ! -e "${'$'}HOME/retried" ]; then
          touch "${'$'}HOME/retried"
          printf '%s\n' 'npm error code EIDLETIMEOUT' >&2
          exit 42
        fi
      fi
      mkdir -p "${'$'}prefix/lib/node_modules"
      case "${'$'}last" in
        @openai/codex-linux-arm64@npm:@openai/codex@$pin-linux-arm64)
          cp -R "${'$'}HOME/fixtures/@openai" "${'$'}prefix/lib/node_modules/@openai" ;;
        opencode-linux-arm64*@${HarnessInstall.OPENCODE_VERSION})
          cp -R "${'$'}HOME/fixtures/opencode" "${'$'}prefix/lib/node_modules/${'$'}{last%@*}" ;;
        *) exit 99 ;;
      esac
    """.trimIndent())
    executable(File(bin, "curl"), """
      #!/bin/sh
      set -eu
      printf '%s\n' "${'$'}*" >> "${'$'}HOME/curl.log"
      case "${'$'}*" in *'/claude-code-releases/${HarnessInstall.CLAUDE_VERSION}/linux-arm64'*) ;; *) exit 99 ;; esac
      while [ "${'$'}1" != -o ]; do shift; done
      if [ -n "${'$'}{PAUSE_DOWNLOAD:-}" ]; then
        printf 'partial' > "${'$'}2"
        kill -KILL "${'$'}PPID"
        exit 137
      fi
      case "${'$'}{CURL_EXIT:-}" in
        28) exit 28 ;;
        403) printf '403'; exit 22 ;;
      esac
      cp "${'$'}HOME/fixtures/claude" "${'$'}2"
    """.trimIndent())
    executable(File(bin, "sha256sum"), """
      #!/bin/sh
      IFS=' ' read -r checksum path
      [ -n "${'$'}checksum" ] && [ "${'$'}{BAD_CHECKSUM:-0}" = 0 ] &&
        cmp -s "${'$'}path" "${'$'}HOME/fixtures/claude"
    """.trimIndent())
    codex(File(home, "fixtures/@openai/codex"), pin, nested = false)
    val opencode = File(home, "fixtures/opencode")
    payload(File(opencode, "bin/opencode"), HarnessInstall.OPENCODE_VERSION)
    File(opencode, "package.json").writeText("""{"version":"${HarnessInstall.OPENCODE_VERSION}"}""")
    payload(File(home, "fixtures/claude"), "${HarnessInstall.CLAUDE_VERSION} (Claude Code)")
  }

  private fun ensure(
    tool: String = "codex",
    mode: String = "reuse",
    env: Map<String, String> = emptyMap(),
  ): Pair<Int, String> {
    val output = File(temp.root, "output-${System.nanoTime()}")
    val body = "set -eu\n$script\nagent_name_and_version $tool\nensure_agent $mode\nvalidated_agent_version \"\$agent_launcher\""
    val process = ProcessBuilder("/bin/sh", "-c", body).redirectErrorStream(true).redirectOutput(output)
    process.environment().putAll(mapOf("HOME" to home.path, "PATH" to "${bin.path}:${System.getenv("PATH")}"))
    process.environment().putAll(env)
    val running = process.start()
    if (!running.waitFor(15, TimeUnit.SECONDS)) {
      running.destroyForcibly()
      throw AssertionError("install fixture timed out: ${output.readText()}")
    }
    return running.exitValue() to output.readText()
  }

  private fun preserved() {
    assertEquals("credentials", File(home, ".codex/auth.json").readText())
    assertEquals("configuration", File(home, ".codex/config.toml").readText())
    assertEquals("folders and sign-in", File(home, ".claude.json").readText())
    assertEquals("sessions", File(home, ".local/share/opencode/storage").readText())
    assertEquals("work", File(home, "workspace/code").readText())
  }

  private fun launcher() = ProotSessionLauncher(
    ProotRuntimeLocator.LocatedRuntime(File(temp.root, "proot"), File(temp.root, "loader"), temp.root, "5.4.0"),
    File(temp.root, "scratch"),
  )

  @Test fun allPinsUseOneNativeProbeAndReopenOffline() {
    fixture()
    val pins = mapOf("codex" to pin, "claude" to HarnessInstall.CLAUDE_VERSION, "opencode" to HarnessInstall.OPENCODE_VERSION)
    for ((tool, version) in pins) {
      val installed = ensure(tool)
      assertEquals(installed.second, 0, installed.first)
      assertEquals(version, launcher().installedAgentVersion(home, tool))
      val offline = ensure(tool, env = mapOf("NPM_FAIL" to "8", "PROBE_TIMEOUT" to "1", "BAD_CHECKSUM" to "1"))
      assertEquals(offline.second, 0, offline.first)
      assertEquals(version, offline.second.trim())
    }
    assertEquals(3, File(home, "probe.log").readLines().size)
    assertEquals(2, File(home, "npm.log").readLines().size)
    assertEquals(1, File(home, "curl.log").readLines().size)
    preserved()
  }

  @Test fun upgradesLegacyInstallAndRollsBackWithoutMovingPayloads() {
    fixture()
    val older = codex(packageRoot, "0.115.0", nested = true)
    val legacy = ensure(env = mapOf("NPM_FAIL" to "8"))
    assertEquals(legacy.second, 0, legacy.first)
    assertEquals("0.115.0", launcher().installedAgentVersion(home, "codex"))
    assertFalse(File(home, "npm.log").exists())
    val replaced = ensure(mode = "reinstall")
    assertEquals(replaced.second, 0, replaced.first)
    val newPayload = requireNotNull(launcher().installedAgentPayload(home, "codex"))
    assertEquals(pin, launcher().installedAgentVersion(home, "codex"))
    assertNotEquals(older, newPayload)
    val rollback = ensure(mode = "rollback", env = mapOf("NPM_FAIL" to "8"))
    assertEquals(rollback.second, 0, rollback.first)
    assertEquals(older, launcher().installedAgentPayload(home, "codex"))
    assertTrue(newPayload.isFile)
    preserved()
  }

  @Test fun failedOrInterruptedUpdateLeavesActiveAndRetryDeduplicates() {
    fixture()
    val older = codex(packageRoot, "0.115.0", nested = true)
    val legacy = ensure()
    assertEquals(legacy.second, 0, legacy.first)
    val before = active.readText()
    for ((env, exit) in listOf(
      mapOf("NPM_FAIL" to "17") to 17,
      mapOf("PROBE_BAD_VERSION" to "1") to 1,
      mapOf("PAUSE_DOWNLOAD" to "1") to 137,
    )) {
      val result = ensure(mode = "reinstall", env = env)
      assertEquals(result.second, exit, result.first)
      assertEquals(before, active.readText())
      assertEquals(older, launcher().installedAgentPayload(home, "codex"))
    }
    val retried = ensure(mode = "reinstall")
    assertEquals(retried.second, 0, retried.first)
    val installed = active.readText()
    assertEquals(0, ensure(mode = "reinstall").first)
    assertEquals(installed, active.readText())
    assertFalse(File(home, ".local/share/horus-agents/codex/.stage").exists())
    preserved()
  }

  @Test fun repairingBrokenNativePayloadKeepsVersionAndSettings() {
    fixture()
    val installed = ensure("opencode")
    assertEquals(installed.second, 0, installed.first)
    val broken = requireNotNull(launcher().installedAgentPayload(home, "opencode"))
    broken.writeText("corrupt")
    assertNull(launcher().installedAgentVersion(home, "opencode"))
    val repaired = ensure("opencode")
    assertEquals(repaired.second, 0, repaired.first)
    assertEquals(HarnessInstall.OPENCODE_VERSION, launcher().installedAgentVersion(home, "opencode"))
    assertNotEquals(broken, launcher().installedAgentPayload(home, "opencode"))
    assertEquals("corrupt", broken.readText())
    preserved()
  }

  @Test fun healthyNewerLegacyInstallReopensAndBrokenUpgradeCannotDowngrade() {
    fixture()
    val newer = codex(packageRoot, "1.2.3", nested = false)
    val adopted = ensure()
    assertEquals(adopted.second, 0, adopted.first)
    assertEquals("1.2.3", launcher().installedAgentVersion(home, "codex"))
    newer.appendText(" corrupt")
    val repair = ensure()
    assertNotEquals(repair.second, 0, repair.first)
    assertTrue(repair.second, repair.second.contains("1.2.3 was preserved"))
    assertFalse(File(home, "npm.log").exists())
    preserved()
  }

  @Test fun eachAgentMigratesOldPayloadAndRollsBackAfterInterruptedDownload() {
    val expected = mapOf("codex" to pin, "claude" to HarnessInstall.CLAUDE_VERSION, "opencode" to HarnessInstall.OPENCODE_VERSION)
    for ((tool, version) in expected) {
      fixture()
      val old = when (tool) {
        "codex" -> codex(packageRoot, "0.115.0", nested = true)
        "claude" -> File(home, ".local/share/claude/versions/2.1.267").apply {
          payload(this, "2.1.267 (Claude Code)")
          val path = File(home, ".local/bin/claude").toPath()
          path.parent.toFile().mkdirs()
          java.nio.file.Files.createSymbolicLink(path, java.nio.file.Paths.get("../share/claude/versions/2.1.267"))
        }
        else -> File(home, ".local/lib/node_modules/opencode-ai/bin/opencode.exe").apply {
          payload(this, "1.18.4")
          File(requireNotNull(parentFile).parentFile, "package.json").writeText("""{"version":"1.18.4"}""")
        }
      }
      val adopted = ensure(tool)
      assertEquals(adopted.second, 0, adopted.first)
      assertEquals(old, launcher().installedAgentPayload(home, tool))
      val wrapper = File(home, ".local/bin/$tool")
      val original = wrapper.readText()
      val interrupted = ensure(tool, "reinstall", mapOf("PAUSE_DOWNLOAD" to "1"))
      assertEquals(interrupted.second, 137, interrupted.first)
      assertEquals("partial", File(home, ".local/share/horus-agents/$tool/.stage/" + if (tool == "claude") "claude" else "partial").readText())
      assertEquals(original, wrapper.readText())
      preserved()
      val installed = ensure(tool, "reinstall")
      assertEquals(installed.second, 0, installed.first)
      val published = requireNotNull(launcher().installedAgentPayload(home, tool))
      assertEquals(version, launcher().installedAgentVersion(home, tool))
      assertNotEquals(old, published)
      val rollback = ensure(tool, "rollback")
      assertEquals(rollback.second, 0, rollback.first)
      assertEquals(original, wrapper.readText())
      assertTrue(published.isFile)
      preserved()
    }
  }

  @Test fun corruptedElfIsRejectedEvenWithMatchingStamp() {
    fixture()
    for (tool in listOf("codex", "claude", "opencode")) {
      val installed = ensure(tool)
      assertEquals(installed.second, 0, installed.first)
      val payload = requireNotNull(launcher().installedAgentPayload(home, tool))
      val modified = java.nio.file.Files.getLastModifiedTime(payload.toPath())
      val bytes = payload.readBytes().apply { this[0] = 0 }
      payload.writeBytes(bytes)
      java.nio.file.Files.setLastModifiedTime(payload.toPath(), modified)
      assertNull(launcher().installedAgentVersion(home, tool))
      val probesBefore = File(home, "probe.log").readLines().size
      val denied = ensure(tool, env = mapOf("NPM_FAIL" to "17", "BAD_CHECKSUM" to "1"))
      assertNotEquals(denied.second, 0, denied.first)
      assertEquals(probesBefore, File(home, "probe.log").readLines().size)
    }
    preserved()
  }

  @Test fun npmRetriesOnlyTransientErrorsAndAtMostOnce() {
    fixture()
    val recovered = ensure(env = mapOf("NPM_TRANSIENT" to "once"))
    assertEquals(recovered.second, 0, recovered.first)
    val npm = File(home, "npm.log")
    assertEquals(2, npm.readLines().size)
    // A cached package index can predate the pin, which then fails with ETARGET on every retry.
    assertTrue(npm.readLines().none { it.contains("offline") })
    val exhausted = ensure(mode = "reinstall", env = mapOf("NPM_TRANSIENT" to "always"))
    assertEquals(exhausted.second, 42, exhausted.first)
    assertEquals(4, npm.readLines().size)
    val rejected = ensure(mode = "reinstall", env = mapOf("NPM_FAIL" to "19"))
    assertEquals(rejected.second, 19, rejected.first)
    assertEquals(5, npm.readLines().size)
    assertEquals(pin, launcher().installedAgentVersion(home, "codex"))
    preserved()
  }

  @Test fun claudeReinstallReusesOnlyVerifiedPinnedBytesAndProbesTheStagedCopy() {
    fixture()
    val installed = ensure("claude")
    assertEquals(installed.second, 0, installed.first)
    val previous = requireNotNull(launcher().installedAgentPayload(home, "claude"))
    val wrapper = File(home, ".local/bin/claude")
    val oldReceipt = wrapper.readText().replace("horus-agent-v1 ${HarnessInstall.CLAUDE_VERSION} ", "horus-agent-v1 2.0.0 ")
    wrapper.writeText(oldReceipt)
    val offline = ensure("claude", "reinstall", mapOf("CURL_EXIT" to "28"))
    assertEquals(offline.second, 0, offline.first)
    assertEquals(1, File(home, "curl.log").readLines().size)
    assertEquals(2, File(home, "probe.log").readLines().size)
    assertNotEquals(previous, launcher().installedAgentPayload(home, "claude"))
    assertEquals(0, ensure("claude", "rollback").first)
    assertEquals(oldReceipt, wrapper.readText())

    previous.appendText(" corrupt")
    val repaired = ensure("claude")
    assertEquals(repaired.second, 0, repaired.first)
    assertEquals(2, File(home, "curl.log").readLines().size)
    assertEquals(HarnessInstall.CLAUDE_VERSION, launcher().installedAgentVersion(home, "claude"))
    preserved()
  }

  @Test fun curlPreservesTimeoutStatusAndDoesNotRetryDenial() {
    fixture()
    val timedOut = ensure("claude", env = mapOf("CURL_EXIT" to "28"))
    assertEquals(timedOut.second, 28, timedOut.first)
    val curl = File(home, "curl.log")
    assertEquals(2, curl.readLines().size)
    val denied = ensure("claude", env = mapOf("CURL_EXIT" to "403"))
    assertEquals(denied.second, 22, denied.first)
    assertEquals(3, curl.readLines().size)
    assertFalse(File(home, "probe.log").exists())
  }

  @Test fun interruptedPublicationPreservesActiveAndItsRollbackTarget() {
    fixture()
    val original = codex(packageRoot, "0.115.0", nested = true)
    val first = ensure()
    assertEquals(first.second, 0, first.first)
    val update = ensure(mode = "reinstall")
    assertEquals(update.second, 0, update.first)
    val previousActive = active.readText().replace("horus-agent-v1 $pin ", "horus-agent-v1 0.0.1 ")
    active.writeText(previousActive)
    val interrupted = ensure(mode = "reinstall", env = mapOf("PAUSE_BEFORE_PUBLICATION" to "1"))
    assertEquals(interrupted.second, 137, interrupted.first)
    assertEquals(previousActive, active.readText())
    val rollback = ensure(mode = "rollback", env = mapOf("NPM_FAIL" to "8"))
    assertEquals(rollback.second, 0, rollback.first)
    assertEquals(original, launcher().installedAgentPayload(home, "codex"))
    preserved()
  }

  @Test fun standaloneNewerClaudeCanBeAdoptedOfflineWithoutDowngrading() {
    fixture()
    val cli = File(home, ".local/bin/claude")
    payload(cli, "3.1.0 (Claude Code)")
    val original = cli.readBytes()
    val installed = ensure("claude", env = mapOf("BAD_CHECKSUM" to "1"))
    assertEquals(installed.second, 0, installed.first)
    assertEquals("3.1.0", launcher().installedAgentVersion(home, "claude"))
    val retained = requireNotNull(launcher().installedAgentPayload(home, "claude"))
    assertArrayEquals(original, retained.readBytes())
    assertFalse(File(home, "curl.log").exists())
    preserved()
  }

  @Test fun concurrentInstallsDownloadExactlyOnce() {
    fixture()
    val workers = Executors.newFixedThreadPool(2)
    try {
      val results = (1..2).map { workers.submit<Pair<Int, String>> { ensure() } }
      results.forEach { val result = it.get(20, TimeUnit.SECONDS); assertEquals(result.second, 0, result.first) }
      assertEquals(1, File(home, "npm.log").readLines().size)
      assertEquals(1, File(home, "probe.log").readLines().size)
    } finally {
      workers.shutdownNow()
    }
  }
}
