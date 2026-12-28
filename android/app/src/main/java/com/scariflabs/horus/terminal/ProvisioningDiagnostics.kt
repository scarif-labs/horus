package com.scariflabs.horus.terminal

import java.util.concurrent.TimeUnit

/** Fixed summaries only: arbitrary installer output, argv, URLs and paths never cross the bridge. */
internal object ProvisioningText {
  const val MAX_LOG_CHARS = 4096
  const val MAX_LINE_CHARS = 2048
  const val EMPTY = "No diagnostic output was captured."
  const val OMITTED = "Installer output was omitted because it contained no recognized safe diagnostic message."
  const val BACKGROUND_START_BLOCKED = "Android blocked starting the installer in the background."
  val stages = setOf("start", "apk", "apk_failed", "base_ready", "github", "github_failed", "claude", "claude_failed", "codex", "codex_failed", "opencode", "opencode_failed", "normalize", "normalize_failed", "verify", "verify_failed", "ready")
  private val rules = listOf(
    "no space left on device|ENOSPC" to "No space left on device.",
    "out of memory|cannot allocate memory|ENOMEM|JavaScript heap out of memory" to "The installer ran out of memory.",
    "could not get lock|unable to (acquire.*lock|lock database)|failed to open apk database" to "Another package installation holds the package database lock.",
    "dpkg was interrupted" to "Debian package configuration was interrupted.",
    "permission denied|EACCES" to "Permission denied while installing packages.",
    "failed to (extract|commit)|operation not permitted|too many links|function not implemented|read-only file system|cross-device link|I/O error|failure writing output|curl: \\(23\\)|EPERM|EMLINK|EXDEV|EROFS" to "Writing package files to the phone's storage failed.",
    "could not resolve|temporary failure resolving|temporary failure (in name )?resolution|ENOTFOUND|EAI_AGAIN|EAI_NONAME|DNS:" to "Could not resolve a download host.",
    "curl: \\(77\\)|error adding trust anchors|error setting certificate" to "The security certificates needed for downloads are missing or unreadable.",
    "TLS:|SSL certificate|certificate verify failed|certificate not trusted|certificate has expired|not yet valid|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|ERR_TLS_|curl: \\(35\\)" to "The secure download connection failed (TLS).",
    "timed out|ETIMEDOUT|\\bEIDLETIMEOUT\\b|Idle timeout reached for host|curl: \\(28\\)" to "A download connection timed out.",
    "ENETUNREACH|ECONN|EHOSTUNREACH|failed to fetch|unable to fetch|fetch failed|network is unreachable|network unreachable|host is unreachable|connection refused|connection reset|socket hang up|network socket disconnected|curl: \\((7|52|56)\\)" to "Network is unreachable while downloading packages.",
    "EBADENGINE|unsupported engine" to "EBADENGINE: incompatible Node.js version.",
    "EBADPLATFORM|unsupported platform|missing optional dependency" to "A required platform package is unavailable.",
    "web page instead of.*installer" to "The download returned a web page instead of an installer.",
    "curl: \\(22\\)|HTTP[^\\n]*(401|403|404|407|429|500|502|503|504)" to "The download server returned an HTTP error.",
    "BAD signature|UNTRUSTED signature|integrity error|integrity check failed|EINTEGRITY|BAD archive|BAD checksum|failed its checksum|hash sum mismatch|checksum mismatch|format is invalid|unexpected end of file" to "A downloaded package was damaged or failed its signature check.",
    "\\bETARGET\\b|no matching version found" to "The requested package version is missing from the package index.",
    "unable to select packages|unable to locate package|has no installation candidate|could not find a repo|no such package|index not found|E404" to "A required package is missing from the package list.",
    "unmet dependencies|broken packages|unsatisfiable constraints|conflicts with" to "Package dependencies could not be resolved.",
    "command not found|no such file or directory" to "A required installation command or file was not found.",
    "^(E:|ERROR:|npm (error|ERR!)|dpkg: error|apk: error)" to "The package manager reported an installation error.",
  ).map { (pattern, summary) -> Regex(pattern, RegexOption.IGNORE_CASE) to summary }
  private val safe = rules.map { it.second }.toSet() + setOf(EMPTY, OMITTED, BACKGROUND_START_BLOCKED)
  // Only these known npm codes and small numbers are exported, never other text.
  private const val NPM_CODES =
    "ETARGET|E[45][0-9]{2}|EACCES|EAI_AGAIN|EAI_FAIL|EBADENGINE|EBADPLATFORM|EBUSY|ECONNABORTED|ECONNREFUSED|ECONNRESET|EEXIST|EHOSTUNREACH|EIDLETIMEOUT|EINTEGRITY|EINVAL|EIO|EJSONPARSE|ELOOP|EMFILE|EMLINK|ENETUNREACH|ENOENT|ENOMEM|ENOSPC|ENOTCACHED|ENOTDIR|ENOTEMPTY|ENOTFOUND|ENOVERSIONS|EPERM|EPIPE|EPROTO|ERESOLVE|EROFS|ERR_SOCKET_TIMEOUT|ETIMEDOUT|EUSAGE|EXDEV|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|UNABLE_TO_VERIFY_LEAF_SIGNATURE|[0-9]{1,3}"
  private const val CODE_PREFIX = "Installer error code: "
  private val codeRules = listOf(
    "npm" to "^npm (?:error|ERR!) code ($NPM_CODES)$",
    "curl" to "^curl: \\(([0-9]{1,2})\\)",
    "dpkg" to "returned error exit status ([0-9]{1,3})$",
    "apk" to "script exited with error ([0-9]{1,3})$",
  ).map { (tool, pattern) -> tool to Regex(pattern) }
  private val safeCode = Regex("^$CODE_PREFIX(?:npm (?:$NPM_CODES)|curl [0-9]{1,2}|(?:dpkg|apk) [0-9]{1,3})$")
  /** The fixed lines that stand in for one line of installer output. */
  fun project(line: String): List<String> = if (safeCode.matches(line)) listOf(line) else listOfNotNull(summary(line), code(line))
  private fun code(line: String): String? = codeRules.firstNotNullOfOrNull { (tool, pattern) ->
    pattern.find(line)?.let { "$CODE_PREFIX$tool ${it.groupValues[1]}" }
  }
  private fun summary(line: String): String? = if (line in safe) line else rules.firstOrNull { it.first.containsMatchIn(line) }?.second
}

/** All fields are bounded and request-free, including fallback diagnostics for a pre-spawn failure. */
internal data class ProvisioningResult(
  val outcome: String,
  val exitCode: Int? = null,
  val stage: String? = null,
  val commandExitCode: Int? = null,
  val log: String = ProvisioningText.EMPTY,
) {
  val succeeded: Boolean get() = outcome == "succeeded"
  fun errorCode(): String = when {
    log.contains("EBADENGINE") -> "toolchain_node_version"
    log.contains("No space left on device") -> "toolchain_install_failed"
    log.contains("Permission denied") -> "toolchain_permissions"
    log.contains("download host") || log.contains("Network is unreachable") || log.contains("secure download connection failed") || log.contains("connection timed out") -> "toolchain_network"
    log.contains("platform package is unavailable") -> "toolchain_install_failed"
    stage == "github_failed" -> "toolchain_github_install_failed"
    stage == "codex_failed" -> "toolchain_codex_install_failed"
    stage == "opencode_failed" -> "toolchain_opencode_install_failed"
    stage == "normalize_failed" -> "toolchain_normalization_failed"
    stage == "verify_failed" || outcome == "incomplete" -> "toolchain_incomplete"
    else -> "toolchain_install_failed"
  }
  fun fields(): Map<String, Any> = buildMap {
    put("outcome", outcome.takeIf { it in setOf("failed", "timed_out", "cancelled", "spawn_failed", "not_started", "incomplete") } ?: "failed")
    stage?.takeIf { it in ProvisioningText.stages }?.let { put("stage", it) }
    exitCode?.takeIf { it in 0..255 }?.let { put("exitCode", it) }
    commandExitCode?.takeIf { it in 0..255 }?.let { put("commandExitCode", it) }
    val safeOutput = ProvisioningOutput().apply { append(log); finish() }
    put("log", safeOutput.result(outcome, exitCode).log)
  }
  fun withPrivateFallback(stageText: String, privateTail: String?): ProvisioningResult {
    val output = ProvisioningOutput()
    privateTail?.let { output.append(it); output.finish() }
    val fallback = output.result(outcome, exitCode)
    val currentStage = stageText.takeIf { it in ProvisioningText.stages } ?: stage ?: fallback.stage
    return copy(
      outcome = if (succeeded && currentStage?.endsWith("_failed") == true) "incomplete" else outcome,
      stage = currentStage,
      commandExitCode = commandExitCode ?: fallback.commandExitCode,
      log = if ((log == ProvisioningText.EMPTY || log == ProvisioningText.OMITTED) && !privateTail.isNullOrBlank()) fallback.log else log,
    )
  }
  companion object {
    val STRING_FIELDS = listOf("outcome", "stage", "log")
    val INT_FIELDS = listOf("exitCode", "commandExitCode")
  }
}

/** Bounded line parser; oversized lines are dropped whole, never exported as a truncated secret. */
internal class ProvisioningOutput {
  private val pending = StringBuilder()
  private var oversized = false
  private var observed = false
  private var stage: String? = null
  private var commandExit: Int? = null
  private val summaries = linkedSetOf<String>()
  @Synchronized fun append(text: String) {
    text.forEach { ch ->
      if (ch == '\n' || ch == '\r') {
        if (!oversized) line(pending.toString())
        pending.setLength(0); oversized = false
      } else if (!oversized) {
        if (pending.length < ProvisioningText.MAX_LINE_CHARS) pending.append(ch)
        else { pending.setLength(0); oversized = true; observed = true }
      }
    }
  }
  @Synchronized fun finish() {
    if (!oversized) line(pending.toString())
    pending.setLength(0); oversized = false
  }
  private fun line(raw: String) {
    val text = raw.replace(Regex("\\u001b\\[[0-?]*[ -/]*[@-~]"), "").trim()
    if (text.startsWith("HORUS_INSTALL_STAGE=")) {
      text.substringAfter('=').takeIf { it in ProvisioningText.stages }?.let { stage = it }
    } else if (text.startsWith("HORUS_INSTALL_COMMAND_EXIT=")) {
      text.substringAfter('=').toIntOrNull()?.takeIf { it in 0..255 }?.let { commandExit = it }
    } else if (text.isNotEmpty()) {
      observed = true
      summaries.addAll(ProvisioningText.project(text))
    }
  }
  @Synchronized fun result(outcome: String, exit: Int?): ProvisioningResult = ProvisioningResult(
    outcome, exit, stage, commandExit,
    summaries.joinToString("\n").take(ProvisioningText.MAX_LOG_CHARS).ifEmpty { if (observed) ProvisioningText.OMITTED else ProvisioningText.EMPTY },
  )
}

/** Same process/stop policy as the service; extraction permits host regression tests without Android. */
internal object ProvisioningProcess {
  fun run(
    launch: ProotSessionLauncher.LaunchSpec,
    timeoutMs: Long,
    started: (Process) -> Unit = {},
    finished: (Process) -> Unit = {},
    stop: (Process) -> Unit = ::stop,
  ): ProvisioningResult {
    val output = ProvisioningOutput()
    val process = try {
      ProcessBuilder(launch.argv).apply {
        launch.workingDirectory?.let(::directory)
        environment().clear()
        launch.environment.forEach { entry ->
          val separator = entry.indexOf('=')
          if (separator > 0) environment()[entry.substring(0, separator)] = entry.substring(separator + 1)
        }
        redirectErrorStream(true)
      }.start()
    } catch (_: Exception) { return output.result("spawn_failed", null) }
    started(process)
    val drain = Thread {
      try {
        val reader = process.inputStream.reader(Charsets.UTF_8)
        val buffer = CharArray(1024)
        while (true) {
          val count = reader.read(buffer)
          if (count < 0) break
          output.append(String(buffer, 0, count))
        }
      } catch (_: Exception) {
        // Closing the process stream during bounded teardown interrupts the drain.
      } finally { output.finish() }
    }.apply { name = "horus-toolchain-output"; isDaemon = true }
    drain.start()
    var outcome = "failed"
    var interrupted = false
    fun joinDrain() {
      try { drain.join(500) } catch (_: InterruptedException) { interrupted = true }
    }
    try {
      outcome = if (!process.waitFor(timeoutMs, TimeUnit.MILLISECONDS)) {
        stop(process); "timed_out"
      } else if (process.exitValue() == 0) "succeeded" else "failed"
    } catch (_: InterruptedException) {
      interrupted = true
      stop(process)
      outcome = "cancelled"
    } finally {
      try {
        finished(process)
        // Give already-exited output a bounded drain window; descendants may keep the pipe open.
        if (!interrupted) joinDrain()
        runCatching { process.inputStream.close() }
        if (drain.isAlive) {
          drain.interrupt()
          joinDrain()
        }
      } finally {
        // Restoring the flag before joining the drain could let join consume it again.
        if (interrupted) Thread.currentThread().interrupt()
      }
    }
    val result = output.result(outcome, runCatching { process.exitValue() }.getOrNull())
    return if (result.succeeded && result.stage?.endsWith("_failed") == true) result.copy(outcome = "incomplete") else result
  }
  private fun stop(process: Process) {
    runCatching { process.destroy() }
    if (runCatching { process.waitFor(2000, TimeUnit.MILLISECONDS) }.getOrDefault(false)) return
    runCatching { process.destroyForcibly() }
    runCatching { process.waitFor(2000, TimeUnit.MILLISECONDS) }
  }
}
