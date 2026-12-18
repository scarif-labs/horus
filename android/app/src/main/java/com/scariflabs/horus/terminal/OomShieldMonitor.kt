package com.scariflabs.horus.terminal

import java.io.File
import java.nio.file.Files
import org.json.JSONObject

/**
 * Memory observations sampled from /proc/<pid>/status and /proc/meminfo for a
 * running guest session, used both by the Agent OOM Shield and for post-mortem
 * diagnostics when Android kills a process with SIGKILL (exit 137).
 */
data class ProcessMemoryStats(
  val pid: Long,
  val vmHwmBytes: Long,
  val vmRssBytes: Long,
  val rssAnonBytes: Long,
  val comm: String? = null,
)

/**
 * Protects the primary AI coding harness (Claude Code, OpenCode, Codex) and
 * PRoot leader from kernel OOM kills by raising `oom_score_adj` on disposable
 * child build/test/LSP processes spawned beneath the agent.
 *
 * Linux allows an unprivileged process to raise `oom_score_adj` of its own
 * same-domain children (never lower it below the inherited floor). When RAM
 * runs out, the kernel kills the runaway `npm run build` / `pytest` / `cargo`
 * child instead of killing the agent session itself.
 */
class OomShieldMonitor(
  private val procRoot: File = File("/proc"),
  private val processTree: ProcessTree = ProcessTree(procRoot),
  private val legacyLowMemoryKillerPresent: () -> Boolean = {
    File("/sys/module/lowmemorykiller/parameters/minfree").exists()
  },
) {

  data class ShieldPassResult(
    val shieldedPids: Int,
    val peakAgentStats: ProcessMemoryStats?,
    val selinuxDenied: Boolean,
  )

  private val targetChildAdj: Int by lazy {
    if (legacyLowMemoryKillerPresent()) LEGACY_LMK_CHILD_ADJ else LMKD_CHILD_ADJ
  }

  /**
   * Walks [leaderPid]'s descendant tree, protects PRoot + the primary agent
   * process (shallowest process matching the harness or direct child of PRoot),
   * raises `oom_score_adj` on deeper tool/build descendants, and samples peak
   * memory usage of the heaviest process in the session tree.
   */
  fun shieldAndSampleSession(
    leaderPid: Long,
    isHarnessSession: Boolean,
  ): ShieldPassResult {
    if (leaderPid <= 0L) return ShieldPassResult(0, null, false)
    val descendants = processTree.descendants(leaderPid)
    if (descendants.isEmpty()) {
      return ShieldPassResult(0, readProcessMemory(leaderPid), false)
    }

    val protectedPids = LinkedHashSet<Long>(4)
    protectedPids.add(leaderPid)

    // Direct children of PRoot (depth 1) and the primary agent executable
    // (depth 1-2) are protected; anything spawned underneath them is a
    // disposable tool/build/test child.
    val directChildren = directChildrenOf(leaderPid)
    protectedPids.addAll(directChildren)

    if (isHarnessSession) {
      for (child in directChildren) {
        val comm = readComm(child)
        // If depth-1 is a wrapper shell (sh/zsh) that hasn't exec'd yet or
        // runs a single harness child, protect the shallowest agent binary.
        if (comm != null && comm in SHELL_COMMS) {
          for (grandchild in directChildrenOf(child)) {
            val gComm = readComm(grandchild)
            if (gComm != null && isPrimaryAgentComm(gComm)) {
              protectedPids.add(grandchild)
            }
          }
        }
      }
    }

    var shielded = 0
    var selinuxDenied = false
    var heaviest: ProcessMemoryStats? = readProcessMemory(leaderPid)

    for (pid in descendants) {
      val stats = readProcessMemory(pid)
      if (stats != null && (heaviest == null || stats.vmHwmBytes > heaviest.vmHwmBytes)) {
        heaviest = stats
      }
      if (pid in protectedPids) continue
      when (raiseOomScoreAdj(pid, targetChildAdj)) {
        AdjWriteResult.UPDATED -> shielded += 1
        AdjWriteResult.DENIED -> selinuxDenied = true
        AdjWriteResult.UNCHANGED, AdjWriteResult.MISSING -> Unit
      }
    }

    return ShieldPassResult(
      shieldedPids = shielded,
      peakAgentStats = heaviest,
      selinuxDenied = selinuxDenied,
    )
  }

  /** Reads `VmHWM`, `VmRSS`, and `RssAnon` from `/proc/<pid>/status`. */
  fun readProcessMemory(pid: Long): ProcessMemoryStats? {
    if (pid <= 0L) return null
    val statusText = runCatching { File(procRoot, "$pid/status").readText().take(8192) }.getOrNull()
      ?: return null
    var vmHwmKb = 0L
    var vmRssKb = 0L
    var rssAnonKb = 0L
    var name: String? = null
    for (line in statusText.lineSequence()) {
      when {
        line.startsWith("Name:") -> name = line.substringAfter(':').trim()
        line.startsWith("VmHWM:") -> vmHwmKb = parseProcKb(line)
        line.startsWith("VmRSS:") -> vmRssKb = parseProcKb(line)
        line.startsWith("RssAnon:") -> rssAnonKb = parseProcKb(line)
      }
    }
    return ProcessMemoryStats(
      pid = pid,
      vmHwmBytes = vmHwmKb * 1024L,
      vmRssBytes = vmRssKb * 1024L,
      rssAnonBytes = rssAnonKb * 1024L,
      comm = name,
    )
  }

  /** Reads `MemAvailable` from `/proc/meminfo` in bytes, or null when unreadable. */
  fun readMemAvailableBytes(): Long? {
    val text = runCatching { File(procRoot, "meminfo").readText().take(4096) }.getOrNull() ?: return null
    for (line in text.lineSequence()) {
      if (line.startsWith("MemAvailable:")) {
        return parseProcKb(line) * 1024L
      }
    }
    return null
  }

  private enum class AdjWriteResult { UPDATED, UNCHANGED, MISSING, DENIED }

  private fun raiseOomScoreAdj(pid: Long, desiredAdj: Int): AdjWriteResult {
    val adjFile = File(procRoot, "$pid/oom_score_adj")
    if (!adjFile.isFile) return AdjWriteResult.MISSING
    val current = runCatching { adjFile.readText().trim().toIntOrNull() }.getOrNull()
      ?: return AdjWriteResult.MISSING
    if (current >= desiredAdj) return AdjWriteResult.UNCHANGED
    return try {
      adjFile.writeText("$desiredAdj\n")
      AdjWriteResult.UPDATED
    } catch (_: SecurityException) {
      AdjWriteResult.DENIED
    } catch (error: java.io.IOException) {
      // Transient EACCES can happen during execve; caller treats repeated denials softly.
      if (error.message?.contains("EACCES", ignoreCase = true) == true ||
        error.message?.contains("Permission denied", ignoreCase = true) == true
      ) {
        AdjWriteResult.DENIED
      } else {
        AdjWriteResult.MISSING
      }
    }
  }

  private fun directChildrenOf(pid: Long): List<Long> {
    val file = File(procRoot, "$pid/task/$pid/children")
    return runCatching { file.readText().take(4096).trim() }
      .getOrDefault("")
      .split(Regex("\\s+"))
      .mapNotNull { it.toLongOrNull() }
      .filter { it > 0L }
  }

  private fun readComm(pid: Long): String? =
    runCatching { File(procRoot, "$pid/comm").readText().trim() }.getOrNull()

  private fun isPrimaryAgentComm(comm: String): Boolean {
    val lower = comm.lowercase()
    return PRIMARY_AGENT_PREFIXES.any { lower.startsWith(it) }
  }

  private fun parseProcKb(line: String): Long {
    val body = line.substringAfter(':').trim()
    val firstToken = body.substringBefore(' ').trim()
    return firstToken.toLongOrNull()?.coerceAtLeast(0L) ?: 0L
  }

  companion object {
    /** High OOM adj on Android 10+ (userspace lmkd ignores unregistered children; kernel OOM picks these first). */
    const val LMKD_CHILD_ADJ = 900
    /** Moderate adj on Android 7-9 kernels with legacy in-kernel lowmemorykiller so children aren't killed prematurely. */
    const val LEGACY_LMK_CHILD_ADJ = 400
    private val SHELL_COMMS = setOf("sh", "zsh", "bash", "busybox", "dash")
    private val PRIMARY_AGENT_PREFIXES = listOf("claude", "opencode", "codex")
  }
}

/**
 * Post-mortem memory diagnostic written by `:terminal` when a session exits via
 * SIGKILL (exit 137) or an unexpected signal, read by the UI process to explain
 * OOM kills cleanly to the user.
 */
data class OomExitDiagnostic(
  val sessionId: String,
  val toolchain: String,
  val exitCode: Int?,
  val signal: String?,
  val reason: String,
  val vmHwmBytes: Long?,
  val rssAnonBytes: Long?,
  val memAvailableBytes: Long?,
  val comm: String?,
  val recordedAtMs: Long,
)

class OomDiagnosticStore(
  private val file: File,
  private val clock: () -> Long = System::currentTimeMillis,
) {
  @Synchronized
  fun write(record: OomExitDiagnostic): Boolean {
    val parent = file.parentFile ?: return false
    if (Files.isSymbolicLink(parent.toPath())) return false
    if (!parent.isDirectory && !parent.mkdirs() && !parent.isDirectory) return false
    if (Files.isSymbolicLink(file.toPath())) return false
    val temporary = File(parent, ".${file.name}.tmp")
    if (Files.isSymbolicLink(temporary.toPath())) return false
    return runCatching {
      val json = JSONObject().apply {
        put("sessionId", record.sessionId)
        put("toolchain", record.toolchain)
        put("exitCode", record.exitCode ?: JSONObject.NULL)
        put("signal", record.signal ?: JSONObject.NULL)
        put("reason", record.reason)
        put("vmHwmBytes", record.vmHwmBytes ?: JSONObject.NULL)
        put("rssAnonBytes", record.rssAnonBytes ?: JSONObject.NULL)
        put("memAvailableBytes", record.memAvailableBytes ?: JSONObject.NULL)
        put("comm", record.comm ?: JSONObject.NULL)
        put("recordedAtMs", record.recordedAtMs)
      }
      temporary.writeText(json.toString(), Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        temporary.delete()
        false
      } else {
        true
      }
    }.getOrElse {
      temporary.delete()
      false
    }
  }

  @Synchronized
  fun readRecent(
    sessionId: String? = null,
    maxAgeMs: Long = DEFAULT_MAX_AGE_MS,
  ): OomExitDiagnostic? {
    if (Files.isSymbolicLink(file.toPath()) || !file.isFile || file.length() !in 1..MAX_FILE_BYTES) {
      return null
    }
    return runCatching {
      val json = JSONObject(file.readText(Charsets.UTF_8))
      val storedSessionId = json.optString("sessionId", "").takeIf { it.isNotEmpty() } ?: return@runCatching null
      val requested = sessionId?.takeIf { it.isNotEmpty() }
      if (requested != null && storedSessionId != requested) return@runCatching null
      val recordedAtMs = json.optLong("recordedAtMs", -1L)
      if (recordedAtMs <= 0L) return@runCatching null
      if (clock() - recordedAtMs > maxAgeMs) return@runCatching null
      OomExitDiagnostic(
        sessionId = storedSessionId,
        toolchain = json.optString("toolchain", TerminalRuntimeContract.TOOLCHAIN_TARGET_SHELL),
        exitCode = if (json.has("exitCode") && !json.isNull("exitCode")) json.getInt("exitCode") else null,
        signal = if (json.has("signal") && !json.isNull("signal")) json.getString("signal") else null,
        reason = json.optString("reason", TerminalSessionSupervisor.REASON_PROCESS_EXIT),
        vmHwmBytes = if (json.has("vmHwmBytes") && !json.isNull("vmHwmBytes")) json.getLong("vmHwmBytes") else null,
        rssAnonBytes = if (json.has("rssAnonBytes") && !json.isNull("rssAnonBytes")) json.getLong("rssAnonBytes") else null,
        memAvailableBytes = if (json.has("memAvailableBytes") && !json.isNull("memAvailableBytes")) json.getLong("memAvailableBytes") else null,
        comm = if (json.has("comm") && !json.isNull("comm")) json.getString("comm") else null,
        recordedAtMs = recordedAtMs,
      )
    }.getOrNull()
  }

  companion object {
    const val FILE_NAME = "last-oom-exit.json"
    const val DEFAULT_MAX_AGE_MS = 10L * 60L * 1000L
    private const val MAX_FILE_BYTES = 8_192L

    fun defaultFile(filesDir: File): File =
      File(filesDir, "${TerminalRuntimeContract.STORAGE_ROOT_DIR_NAME}/settings/$FILE_NAME")
  }
}
