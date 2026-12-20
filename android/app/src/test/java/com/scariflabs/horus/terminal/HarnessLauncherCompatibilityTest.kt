package com.scariflabs.horus.terminal

import java.io.File
import java.nio.file.Files
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test

class HarnessLauncherCompatibilityTest {
  @Test
  fun debianSwitchChecksRealAndEffectiveIdsAndSupplementaryGroupsBeforeExec() = withFixture { bin ->
    writeExecutable(bin, "setpriv", """
      [ "${'$'}1" = --reuid=61001 ] && [ "${'$'}2" = --regid=61000 ] &&
        [ "${'$'}3" = --clear-groups ] && [ "${'$'}4" = -- ] || exit 127
      if [ "${'$'}{FIXTURE_SETGROUPS_DENIED:-0}" = 1 ]; then
        printf '%s\n' 'setpriv: setgroups failed: Operation not permitted' >&2
        exit 127
      fi
      shift 4
      exec "${'$'}@"
    """.trimIndent())
    writeExecutable(bin, "id", """
      case "${'$'}1" in
        -u) echo "${'$'}{FIXTURE_UID:-61001}" ;;
        -ru) echo "${'$'}{FIXTURE_RUID:-61001}" ;;
        -g) echo "${'$'}{FIXTURE_GID:-61000}" ;;
        -rg) echo "${'$'}{FIXTURE_RGID:-61000}" ;;
        -G) echo "${'$'}{FIXTURE_GROUPS:-61000}" ;;
        *) exit 1 ;;
      esac
    """.trimIndent())
    val payload = """env HOME='/home/harness' /bin/sh -c 'printf "%s|%s\n" "${'$'}HOME" "${'$'}1"; exit 23' harness 'an argument'"""
    val script = "${ProotSessionLauncher.DEBIAN_USER_SWITCH_SCRIPT}\nhorus_drop_privileges 61001 61000 $payload"
    assertEquals(23 to "/home/harness|an argument", run(bin, "/bin/sh", script))
    for ((name, value) in listOf(
      "FIXTURE_UID" to "0", "FIXTURE_RUID" to "0", "FIXTURE_GID" to "0", "FIXTURE_RGID" to "0",
      "FIXTURE_GROUPS" to "61000 3003",
    )) {
      val (status, output) = run(bin, "/bin/sh", script, mapOf(name to value))
      assertEquals(name, 126, status)
      assertEquals("Horus could not switch to the requested Linux user.", output)
    }
    assertEquals(127 to "setpriv: setgroups failed: Operation not permitted",
      run(bin, "/bin/sh", script, mapOf("FIXTURE_SETGROUPS_DENIED" to "1")))
  }

  @Test
  fun savedClaudeTileLosesThePinnedSocketAndExecsClaudeThroughZsh() = withFixture { bin ->
    val runtime = ProotRuntimeLocator.LocatedRuntime(
      prootBin = File(bin, "libproot.so"),
      loaderBin = File(bin, "libproot_loader.so"),
      libraryDir = bin,
      prootVersion = "5.4.0",
    )
    val rootfs = File(bin, "rootfs").apply { mkdir() }
    val home = File(bin, "home").apply { mkdir() }
    val hostProc = File(bin, "proc").apply { mkdir() }
    File(rootfs, "etc").mkdir()
    val oldSocket = """--messaging-socket-path "/tmp/claude-messaging-${'$'}(id -u)/${'$'}${'$'}.sock""""
    val zshrc = File(home, ".zshrc").apply {
      writeText("""
        # User configuration
        ${ProotSessionLauncher.ZSHRC_BEGIN}
        claude() { command claude $oldSocket "${'$'}@"; }
        ${ProotSessionLauncher.ZSHRC_END}
      """.trimIndent() + "\n")
    }
    val launcher = ProotSessionLauncher(runtime, File(bin, "scratch"), hostProc)
    fun command(sessionCommand: String) = launcher.toolchainSessionLaunchSpec(
      rootfs, home, target = TerminalRuntimeContract.TOOLCHAIN_TARGET_CLAUDE, sessionCommand = sessionCommand,
    ).argv.dropLast(1).last()
    val migrated = command("exec claude $oldSocket --continue")
    assertEquals("exec command claude --continue", migrated)
    assertEquals("exec claude --messaging-socket-path /tmp/custom.sock",
      command("exec claude --messaging-socket-path /tmp/custom.sock"))
    assertTrue(zshrc.readText().startsWith("# User configuration\n"))
    assertFalse(zshrc.readText().contains("--messaging-socket-path"))

    val zsh = System.getenv("HORUS_TEST_ZSH") ?: "/usr/bin/zsh"
    assumeTrue("zsh required for the launcher fixture", File(zsh).canExecute())
    writeExecutable(bin, "claude", """
      printf '[%s]\n' "${'$'}@"
      exit 1
    """.trimIndent())
    assertEquals(1 to "[--continue]", run(bin, zsh, "claude() { echo 'legacy wrapper'; }; $migrated"))
    assertEquals(0 to "[--continue]\nback in shell",
      run(bin, zsh, "claude --continue; printf '%s\\n' 'back in shell'"))
  }

  private fun withFixture(test: (File) -> Unit) {
    val bin = Files.createTempDirectory("horus-harness-launcher").toFile()
    try {
      test(bin)
    } finally {
      bin.deleteRecursively()
    }
  }

  private fun writeExecutable(bin: File, name: String, body: String) {
    val file = File(bin, name)
    file.writeText("#!/bin/sh\n$body\n")
    assertTrue(file.setExecutable(true))
  }

  private fun run(bin: File, shell: String, script: String, env: Map<String, String> = emptyMap()): Pair<Int, String> {
    val process = ProcessBuilder(shell, "-c", script)
      .redirectErrorStream(true)
      .apply {
        environment()["PATH"] = "${bin.path}:/usr/bin:/bin"
        environment().putAll(env)
      }
      .start()
    assertTrue("shell fixture timed out", process.waitFor(10, TimeUnit.SECONDS))
    return process.exitValue() to process.inputStream.bufferedReader().use { it.readText().trimEnd() }
  }
}
