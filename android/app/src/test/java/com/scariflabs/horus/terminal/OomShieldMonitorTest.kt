package com.scariflabs.horus.terminal

import java.io.File
import java.nio.file.Files
import java.util.Comparator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OomShieldMonitorTest {

  private fun makeProc(
    root: File,
    pid: Long,
    comm: String,
    children: List<Long> = emptyList(),
    adj: Int = 100,
    vmHwmKb: Long = 10_000,
    rssAnonKb: Long = 5_000,
  ) {
    val dir = File(root, pid.toString()).apply { mkdirs() }
    File(dir, "comm").writeText("$comm\n")
    File(dir, "oom_score_adj").writeText("$adj\n")
    File(dir, "status").writeText(
      """
      Name:	$comm
      VmHWM:	   $vmHwmKb kB
      VmRSS:	   $rssAnonKb kB
      RssAnon:	   $rssAnonKb kB
      """.trimIndent() + "\n",
    )
    val taskDir = File(dir, "task/$pid").apply { mkdirs() }
    File(taskDir, "children").writeText(children.joinToString(" "))
  }

  @Test
  fun `shields child tool processes while protecting proot and primary agent`() {
    val procRoot = Files.createTempDirectory("horus-oom-shield").toFile()
    try {
      // Tree: 100 (proot) -> 101 (claude.exe) -> 102 (sh) -> 103 (pytest)
      makeProc(procRoot, 100, "libproot.so", children = listOf(101), adj = 100, vmHwmKb = 4_096)
      makeProc(procRoot, 101, "claude.exe", children = listOf(102), adj = 100, vmHwmKb = 410_000, rssAnonKb = 320_000)
      makeProc(procRoot, 102, "sh", children = listOf(103), adj = 100, vmHwmKb = 2_048)
      makeProc(procRoot, 103, "pytest", children = emptyList(), adj = 100, vmHwmKb = 180_000)

      val monitor = OomShieldMonitor(procRoot = procRoot, legacyLowMemoryKillerPresent = { false })
      val result = monitor.shieldAndSampleSession(100L, isHarnessSession = true)

      assertEquals(2, result.shieldedPids)
      assertEquals("100", File(procRoot, "100/oom_score_adj").readText().trim())
      assertEquals("100", File(procRoot, "101/oom_score_adj").readText().trim())
      assertEquals("900", File(procRoot, "102/oom_score_adj").readText().trim())
      assertEquals("900", File(procRoot, "103/oom_score_adj").readText().trim())

      assertNotNull(result.peakAgentStats)
      assertEquals(101L, result.peakAgentStats!!.pid)
      assertEquals(410_000L * 1024L, result.peakAgentStats!!.vmHwmBytes)
      assertEquals(320_000L * 1024L, result.peakAgentStats!!.rssAnonBytes)
    } finally {
      Files.walk(procRoot.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { Files.deleteIfExists(it) }
      }
    }
  }

  @Test
  fun `uses moderate oom_score_adj when legacy in-kernel lowmemorykiller is present`() {
    val procRoot = Files.createTempDirectory("horus-oom-shield-legacy").toFile()
    try {
      makeProc(procRoot, 200, "libproot.so", children = listOf(201), adj = 100)
      makeProc(procRoot, 201, "opencode.exe", children = listOf(202), adj = 100)
      makeProc(procRoot, 202, "node", children = emptyList(), adj = 100)

      val monitor = OomShieldMonitor(procRoot = procRoot, legacyLowMemoryKillerPresent = { true })
      val result = monitor.shieldAndSampleSession(200L, isHarnessSession = true)

      assertEquals(1, result.shieldedPids)
      assertEquals("400", File(procRoot, "202/oom_score_adj").readText().trim())
    } finally {
      Files.walk(procRoot.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { Files.deleteIfExists(it) }
      }
    }
  }

  @Test
  fun `oom diagnostic store writes atomically, filters by sessionId, and expires after 10 minutes`() {
    val root = Files.createTempDirectory("horus-oom-diag").toFile()
    try {
      var nowMs = 1_700_000_000_000L
      val store = OomDiagnosticStore(OomDiagnosticStore.defaultFile(root), clock = { nowMs })
      assertNull(store.readRecent())

      val record = OomExitDiagnostic(
        sessionId = "s-100-1",
        toolchain = "opencode",
        exitCode = 137,
        signal = "sigkill",
        reason = "process_exit",
        vmHwmBytes = 512L * 1024L * 1024L,
        rssAnonBytes = 390L * 1024L * 1024L,
        memAvailableBytes = 42L * 1024L * 1024L,
        comm = "opencode.exe",
        recordedAtMs = nowMs,
      )
      assertTrue(store.write(record))

      assertEquals(record, store.readRecent(sessionId = null))
      assertEquals(record, store.readRecent(sessionId = "s-100-1"))
      assertNull(store.readRecent(sessionId = "s-100-2"))

      nowMs += OomDiagnosticStore.DEFAULT_MAX_AGE_MS
      assertEquals(record, store.readRecent(sessionId = "s-100-1"))

      nowMs += 1L
      assertNull(store.readRecent(sessionId = "s-100-1"))
      assertNull(store.readRecent(sessionId = null))
    } finally {
      Files.walk(root.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { Files.deleteIfExists(it) }
      }
    }
  }
}
