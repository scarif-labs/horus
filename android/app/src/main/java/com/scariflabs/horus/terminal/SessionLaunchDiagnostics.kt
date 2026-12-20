package com.scariflabs.horus.terminal

/** Short-lived state owned by one PTY, independent of the UI's replay window. */
internal class SessionLaunchDiagnostics {
  data class Snapshot(val stage: String, val agentVersion: String?, val commandExitCode: Int?)

  private val line = StringBuilder()
  private var overflow = false
  private var stage = "start"
  private var agentVersion: String? = null
  private var commandExitCode: Int? = null

  @Synchronized fun append(bytes: ByteArray) {
    if (stage == "session") return
    for (byte in bytes) {
      val ch = byte.toInt().toChar()
      if (ch == '\n' || ch == '\r') {
        if (!overflow && line.isNotEmpty()) accept(line.toString())
        line.setLength(0)
        overflow = false
        if (stage == "session") return
      } else if (line.length < 256) line.append(ch)
      else overflow = true
    }
  }

  private fun accept(raw: String) {
    val marker = raw.replace(CSI, "")
    if (stage == "user_switch") {
      if (marker == "HORUS_AGENT_SESSION_STARTED") stage = "session"
      return
    }
    val value = marker.substringAfter('=', "")
    when {
      marker == "HORUS_TOOLCHAIN_READY" -> {
        stage = "user_switch"
        commandExitCode = null
      }
      marker.startsWith("HORUS_INSTALL_STAGE=") && value in ProvisioningText.stages -> stage = value
      marker.startsWith("HORUS_AGENT_VERSION=") && VERSION.matches(value) -> agentVersion = value
      marker.startsWith("HORUS_INSTALL_COMMAND_EXIT=") ->
        value.toIntOrNull()?.takeIf { it in 0..255 }?.let { commandExitCode = it }
    }
  }

  @Synchronized fun snapshot() = Snapshot(stage, agentVersion, commandExitCode)

  private companion object {
    val VERSION = Regex("""\d{1,6}\.\d{1,6}\.\d{1,6}""")
    val CSI = Regex("\\u001b\\[[0-?]*[ -/]*[@-~]")
  }
}
