package com.scariflabs.horus.terminal

import android.net.ConnectivityManager
import android.system.Os
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Release matrix. Each invocation owns its rootfs, guest users and workspace. */
@RunWith(AndroidJUnit4::class)
class HarnessReleaseDeviceTest {
  @Test(timeout = 5_400_000) fun alpine() = checkDistribution(RootfsCatalog.ALPINE)
  @Test(timeout = 5_400_000) fun debian() = checkDistribution(RootfsCatalog.DEBIAN)

  // Exercise the API 27 regression without requiring any external agent service.
  @Test(timeout = 600_000) fun debianIdentity() = checkDistribution(RootfsCatalog.DEBIAN, identityOnly = true)
  @Test(timeout = 600_000) fun alpineIdentity() = checkDistribution(RootfsCatalog.ALPINE, identityOnly = true)
  @Test(timeout = 1_200_000) fun debianSshIdentity() = checkDistribution(RootfsCatalog.DEBIAN, sshOnly = true)

  private fun checkDistribution(entry: RootfsCatalogEntry, identityOnly: Boolean = false, sshOnly: Boolean = false) {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    check(context.packageName.endsWith(".harnesscheck")) { "Use -PhorusHarnessCheck for an isolated package" }
    val manifest = context.assets.open("alpine-runtime/manifest.json").bufferedReader().use { it.readText() }
    val runtime = (ProotRuntimeLocator(manifest).locate(File(context.applicationInfo.nativeLibraryDir))
      as ProotRuntimeLocator.Location.Available).runtime
    val testRoot = File(context.filesDir, "matrix-${System.nanoTime()}")
    val paths = DistroStorePaths(testRoot)
    val store = DistroStoreCore(paths, HttpArchiveDownloader(), SafeTarExtractor(), ProotGuestProber(runtime, paths.guestTmp))
    val network = context.getSystemService(ConnectivityManager::class.java)
    val launcher = ProotSessionLauncher(
      runtime, paths.guestTmp, hardlinkDir = paths.hardlinks,
      dnsServersProvider = {
        network.activeNetwork?.let { network.getLinkProperties(it)?.dnsServers }?.mapNotNull { it.hostAddress }.orEmpty()
      },
      dnsRedirectPort = GuestDns.port(),
    )
    try {
      val result = store.install(entry = entry, downloadTimeoutMs = 300_000)
      assertTrue("Rootfs ${entry.distro}: $result", result is DistroStoreCore.InstallOutcome.Success)
      val root = requireNotNull(store.activeRootfsDir())
      val workspace = paths.defaultWorkspace.apply { mkdirs() }
      val profile = paths.homeFor(entry.distro).apply { mkdirs() }
      if (sshOnly) {
        checkSshIdentity(launcher, root, profile, workspace, File(testRoot, "ssh.log"))
        return
      }
      val identityFile = File(workspace, ".matrix-filesystem").apply { writeText("guest device identity") }
      val expectedDevice = Os.stat(identityFile.path).st_dev
      val versions = mapOf(
        "codex" to HarnessInstall.CODEX_VERSION,
        "opencode" to HarnessInstall.OPENCODE_VERSION,
        "claude" to HarnessInstall.CLAUDE_VERSION,
      )
      for ((target, version) in versions) {
        val user = requireNotNull(TerminalHarnessUsers.forTarget(target, "tester"))
        val home = paths.harnessHomeFor(entry.distro, user.homeKey).apply { mkdirs() }
        val state = listOf(".config/horus-check", ".local/state/horus-check", ".codex/horus-check").map {
          File(home, it).apply { parentFile!!.mkdirs(); writeText("preserve") }
        }
        fun session(command: String, provision: Boolean = false) = launcher.toolchainSessionLaunchSpec(
          root, home, workspace, user.username, user.uid, user.gid, target, sessionCommand = command, provision = provision,
        )
        fun maintenance(action: String) = launcher.toolchainSessionLaunchSpec(
          root, profile, workspace, "tester", target = "shell", provision = false,
          harnessHomes = listOf(ProotSessionLauncher.HarnessHome(target, user.username, home)),
          sessionCommand = "exec ${ProotSessionLauncher.GUEST_AGENT_INSTALLER_PATH} $target --horus-$action",
        )
        val verifyIdentity = """set -eu
          test "$(id -u)" = ${user.uid}
          test "$(id -ru)" = ${user.uid}
          test "$(id -g)" = ${user.gid}
          test "$(id -rg)" = ${user.gid}
          test "$(id -G)" = ${user.gid}
          test "${'$'}HOME" = /home/${user.username}
          test -w /workspace
          device_id=$(stat -L -c %d /workspace/${identityFile.name})
          if [ "${'$'}device_id" != '$expectedDevice' ]; then
            printf 'Guest device ID %s differs from Android ID %s\n' "${'$'}device_id" '$expectedDevice' >&2
            exit 1
          fi
          printf '%s\n' HORUS_IDENTITY_OK
        """.trimIndent()
        if (identityOnly) {
          val output = execute(session(verifyIdentity))
          assertTrue(output, output.contains("HORUS_IDENTITY_OK"))
          continue
        }
        val expectedVersion = when (target) {
          "codex" -> "codex-cli $version"
          "claude" -> "$version (Claude Code)"
          else -> version
        }
        val probe = """$verifyIdentity
          reported_version=$($target --version)
          test "${'$'}reported_version" = '$expectedVersion'
          echo HORUS_PROBE_OK
        """.trimIndent()
        android.util.Log.i("HorusRelease", "${entry.distro} $target $version cold install")
        val fresh = execute(session(probe, provision = true))
        assertTrue("missing ready/version for $target", fresh.contains("HORUS_AGENT_VERSION=$version") &&
          fresh.contains("HORUS_AGENT_SESSION_STARTED") && fresh.contains("HORUS_PROBE_OK"))
        assertEquals("Invalid installed $target version receipt", version, launcher.installedAgentVersion(home, target))
        val original = requireNotNull(launcher.installedAgentPayload(home, target)) { "Invalid installed $target payload receipt" }
        assertTrue("Ready check failed for $target. Executable locations: " +
          listOf("bin/zsh", "usr/bin/zsh", "bin/ps", "usr/bin/ps").joinToString { path ->
            val file = File(root, path)
            "$path=${file.isFile && file.canExecute()} (symlink=${java.nio.file.Files.isSymbolicLink(file.toPath())})"
          }, launcher.hasProvisionedToolchain(root, home, target))
        android.util.Log.i("HorusRelease", "${entry.distro} $target $version installed")
        val storeDir = File(home, ".local/share/horus-agents/$target")
        // Recreate the durable state of a download stopped before validation.
        val partial = File(storeDir, ".stage/incomplete")
        partial.parentFile!!.mkdirs()
        partial.writeText("partial")
        assertTrue(execute(session(probe)).contains("HORUS_PROBE_OK"))
        assertEquals(original, launcher.installedAgentPayload(home, target))

        // Hold both guests at a barrier until they have reached the command.
        val barrier = File(workspace, ".matrix-$target").apply { check(mkdir()) }
        fun concurrentProbe(slot: String) = """$verifyIdentity
          touch /workspace/${barrier.name}/$slot
          while [ ! -f /workspace/${barrier.name}/go ]; do sleep 1; done
          $probe
        """.trimIndent()
        val firstLog = File(testRoot, "$target-first.log")
        val secondLog = File(testRoot, "$target-second.log")
        val first = start(session(concurrentProbe("first")), firstLog)
        val second = start(session(concurrentProbe("second")), secondLog)
        try {
          val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(120)
          while (!File(barrier, "first").isFile || !File(barrier, "second").isFile) {
            if (!first.isAlive || !second.isAlive || System.nanoTime() >= deadline) {
              throw AssertionError("Concurrent $target sessions did not both reach the barrier.\n" +
                firstLog.readText().takeLast(1000) + secondLog.readText().takeLast(1000))
            }
            Thread.sleep(100)
          }
          assertTrue(first.isAlive && second.isAlive)
          assertTrue(File(barrier, "go").createNewFile())
          assertTrue(await(first, firstLog, 120).contains("HORUS_PROBE_OK"))
          assertTrue(await(second, secondLog, 120).contains("HORUS_PROBE_OK"))
        } finally {
          if (first.isAlive) first.destroyForcibly()
          if (second.isAlive) second.destroyForcibly()
        }
        // Simulate a prior receipt using the already validated native payload.
        // A new install must publish to a different path and keep this payload.
        val wrapper = File(home, ".local/bin/$target")
        val installed = wrapper.readText()
        val previous = installed.replace("horus-agent-v1 $version ", "horus-agent-v1 0.0.1 ")
        assertNotEquals(installed, previous)
        wrapper.writeText(previous)
        execute(maintenance("reinstall"))
        assertTrue("stale download retained", !partial.exists())
        val updated = requireNotNull(launcher.installedAgentPayload(home, target))
        assertNotEquals(original, updated)
        assertTrue(execute(session(probe)).contains("HORUS_PROBE_OK"))
        execute(maintenance("rollback"))
        assertEquals(previous, wrapper.readText())
        assertEquals(original, launcher.installedAgentPayload(home, target))
        // Make the replacement executable unavailable while launching through
        // the restored wrapper. A working replacement cannot mask rollback.
        val hiddenReplacement = File(updated.parentFile, "${updated.name}.matrix-hidden")
        assertTrue("could not isolate replacement binary", updated.renameTo(hiddenReplacement))
        try {
          assertTrue(execute(session(probe)).contains("HORUS_PROBE_OK"))
        } finally {
          assertTrue("could not restore replacement binary", hiddenReplacement.renameTo(updated))
        }
        assertEquals(previous, wrapper.readText())
        assertEquals(original, launcher.installedAgentPayload(home, target))
        state.forEach { assertEquals("preserve", it.readText()) }
        android.util.Log.i("HorusRelease", "${entry.distro} $target $version passed")
      }
    } finally {
      testRoot.deleteRecursively()
    }
  }

  private fun checkSshIdentity(
    launcher: ProotSessionLauncher,
    root: File,
    profile: File,
    workspace: File,
    serverLog: File,
  ) {
    val loopback = InetAddress.getByName("127.0.0.1")
    val port = ServerSocket(0, 1, loopback).use { it.localPort }
    val username = "tester"
    val server = start(launcher.remoteAccessLaunchSpec(root, profile, workspace, username, port = port), serverLog)
    try {
      val deadline = System.nanoTime() + TimeUnit.MINUTES.toNanos(15)
      while (!runCatching { Socket().use { it.connect(InetSocketAddress(loopback, port), 200) } }.isSuccess) {
        if (!server.isAlive || System.nanoTime() >= deadline) {
          throw AssertionError(serverLog.readText().takeLast(2500))
        }
        Thread.sleep(250)
      }
      val client = """
        set -eu
        ssh-keygen -q -t ed25519 -N "" -f "${'$'}HOME/.ssh/matrix"
        cat "${'$'}HOME/.ssh/matrix.pub" > "${'$'}HOME/.ssh/authorized_keys"
        ssh -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
          -p $port -i "${'$'}HOME/.ssh/matrix" $username@127.0.0.1 '
            set -eu
            test "$(id -u)" = ${ProotSessionLauncher.GUEST_UID}
            test "$(id -ru)" = ${ProotSessionLauncher.GUEST_UID}
            test "$(id -g)" = ${ProotSessionLauncher.GUEST_GID}
            test "$(id -rg)" = ${ProotSessionLauncher.GUEST_GID}
            test "$(id -G)" = ${ProotSessionLauncher.GUEST_GID}
            test "${'$'}HOME" = /home/$username
            test -w /workspace
            echo HORUS_SSH_IDENTITY_OK
          '
      """.trimIndent()
      val output = execute(launcher.toolchainSessionLaunchSpec(
        root, profile, workspace, username, target = "shell", sessionCommand = client, provision = false,
      ))
      assertTrue(output, output.contains("HORUS_SSH_IDENTITY_OK"))
    } finally {
      if (server.isAlive) server.destroy()
      if (!server.waitFor(5, TimeUnit.SECONDS)) server.destroyForcibly()
    }
  }

  private fun start(spec: ProotSessionLauncher.LaunchSpec, log: File) = ProcessBuilder(spec.argv).apply {
    spec.workingDirectory?.let(::directory)
    environment().clear()
    spec.environment.forEach { environment()[it.substringBefore('=')] = it.substringAfter('=') }
    redirectErrorStream(true)
    redirectOutput(log)
  }.start()

  private fun await(process: Process, log: File, seconds: Long): String {
    if (!process.waitFor(seconds, TimeUnit.SECONDS)) {
      process.destroyForcibly()
      throw AssertionError("Timed out after ${seconds}s")
    }
    val output = log.readText()
    assertEquals(output.takeLast(1500), 0, process.exitValue())
    return output
  }

  private fun execute(spec: ProotSessionLauncher.LaunchSpec): String {
    val log = File.createTempFile("probe", ".log", InstrumentationRegistry.getInstrumentation().targetContext.cacheDir)
    return try { await(start(spec, log), log, 1200) } finally { log.delete() }
  }
}
