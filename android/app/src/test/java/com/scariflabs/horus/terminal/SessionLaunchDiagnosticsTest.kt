package com.scariflabs.horus.terminal

import org.junit.Assert.assertEquals
import org.junit.Test

class SessionLaunchDiagnosticsTest {
  @Test fun followsSplitMarkersAndIgnoresSubsequentAgentOutput() {
    val state = SessionLaunchDiagnostics()
    fun write(text: String) = text.toByteArray().forEach { state.append(byteArrayOf(it)) }
    write("HORUS_INSTALL_STAGE=codex\r\nHORUS_AGENT_VERSION=0.164.0\n")
    assertEquals(SessionLaunchDiagnostics.Snapshot("codex", "0.164.0", null), state.snapshot())
    write("\u001b[1A\u001b[2KHORUS_TOOLCHAIN_READY\r\nHORUS_INSTALL_HANDOFF=harness_codex\n")
    assertEquals("user_switch", state.snapshot().stage)
    write("\u001b[1A\u001b[2KHORUS_AGENT_SESSION_STARTED\r\n")
    write("HORUS_INSTALL_STAGE=apk_failed\nHORUS_AGENT_VERSION=0.0.0\n")
    assertEquals(SessionLaunchDiagnostics.Snapshot("session", "0.164.0", null), state.snapshot())
  }

  @Test fun recordsOnlyBoundedInstallerFieldsWhenReadyNeverArrives() {
    val state = SessionLaunchDiagnostics()
    state.append(("x".repeat(300) + "HORUS_TOOLCHAIN_READY\nHORUS_AGENT_VERSION=3.2.1/private\n" +
      "HORUS_INSTALL_STAGE=bad\nHORUS_INSTALL_COMMAND_EXIT=900\n").toByteArray())
    assertEquals(SessionLaunchDiagnostics.Snapshot("start", null, null), state.snapshot())
    state.append("HORUS_INSTALL_STAGE=claude_failed\nHORUS_INSTALL_COMMAND_EXIT=137\n".toByteArray())
    assertEquals(SessionLaunchDiagnostics.Snapshot("claude_failed", null, 137), state.snapshot())
  }
}
