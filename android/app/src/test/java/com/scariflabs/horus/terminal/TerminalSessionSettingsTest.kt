package com.scariflabs.horus.terminal

import java.nio.file.Files
import java.util.Comparator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TerminalSessionSettingsTest {

  @Test
  fun `missing and malformed settings use the bounded default`() {
    val root = Files.createTempDirectory("horus-session-settings").toFile()
    try {
      val file = root.resolve("settings/session-settings.json")
      val settings = TerminalSessionSettings(file)
      assertEquals(TerminalSessionContract.DEFAULT_ACTIVE_SESSIONS, settings.readLimit())

      file.parentFile?.mkdirs()
      file.writeText("{\"maxConcurrentSessions\":99}")
      assertEquals(TerminalSessionContract.DEFAULT_ACTIVE_SESSIONS, settings.readLimit())

      file.writeText("{\"maxConcurrentSessions\":1.5}")
      assertEquals(TerminalSessionContract.DEFAULT_ACTIVE_SESSIONS, settings.readLimit())
    } finally {
      Files.walk(root.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { path -> Files.deleteIfExists(path) }
      }
    }
  }

  @Test
  fun `valid limits replace the file atomically and invalid limits are rejected`() {
    val root = Files.createTempDirectory("horus-session-settings-write").toFile()
    try {
      val settings = TerminalSessionSettings(root.resolve("settings/session-settings.json"))
      assertFalse(settings.writeLimit(TerminalSessionContract.MIN_ACTIVE_SESSIONS - 1))
      assertFalse(settings.writeLimit(TerminalSessionContract.MAX_ACTIVE_SESSIONS + 1))
      assertTrue(settings.writeLimit(TerminalSessionContract.MAX_ACTIVE_SESSIONS))
      assertEquals(TerminalSessionContract.MAX_ACTIVE_SESSIONS, settings.readLimit())
    } finally {
      Files.walk(root.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { path -> Files.deleteIfExists(path) }
      }
    }
  }

  @Test
  fun `zsh theme defaults, round-trips, and keeps the other settings`() {
    val root = Files.createTempDirectory("horus-session-settings-theme").toFile()
    try {
      val file = root.resolve("settings/session-settings.json")
      val settings = TerminalSessionSettings(file)
      assertEquals(ZshTheme.DEFAULT, settings.readZshTheme())
      assertTrue(settings.writeLimit(TerminalSessionContract.MAX_ACTIVE_SESSIONS))
      assertTrue(settings.writeZshTheme(ZshTheme.AGNOSTER))
      assertEquals(ZshTheme.AGNOSTER, settings.readZshTheme())
      assertEquals(TerminalSessionContract.MAX_ACTIVE_SESSIONS, settings.readLimit())

      // A theme id from a newer build falls back to the default.
      file.writeText("{\"zshTheme\":\"spaceship\"}")
      assertEquals(ZshTheme.DEFAULT, settings.readZshTheme())
    } finally {
      Files.walk(root.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { path -> Files.deleteIfExists(path) }
      }
    }
  }

  @Test
  fun `low memory mode and auto hibernate idle round-trip and preserve other keys`() {
    val root = Files.createTempDirectory("horus-session-settings-memory").toFile()
    try {
      val file = root.resolve("settings/session-settings.json")
      val settings = TerminalSessionSettings(file)
      assertEquals(LowMemoryMode.AUTO, settings.readLowMemoryMode())
      assertTrue(settings.readAutoHibernateIdle(defaultValue = true))
      assertFalse(settings.readAutoHibernateIdle(defaultValue = false))
      assertEquals(1, settings.readLimit(defaultLimit = 1))

      assertTrue(settings.writeLimit(3))
      assertTrue(settings.writeLowMemoryMode(LowMemoryMode.ON))
      assertTrue(settings.writeAutoHibernateIdle(false))

      assertEquals(LowMemoryMode.ON, settings.readLowMemoryMode())
      assertFalse(settings.readAutoHibernateIdle(defaultValue = true))
      assertEquals(3, settings.readLimit(defaultLimit = 1))

      assertTrue(settings.writeLowMemoryMode(LowMemoryMode.OFF))
      assertTrue(settings.writeAutoHibernateIdle(true))

      assertEquals(LowMemoryMode.OFF, settings.readLowMemoryMode())
      assertTrue(settings.readAutoHibernateIdle(defaultValue = false))
      assertEquals(3, settings.readLimit(defaultLimit = 1))

      // Unknown lowMemoryMode values fall back to AUTO without crashing.
      file.writeText("{\"lowMemoryMode\":\"turbo\",\"autoHibernateIdle\":false}")
      assertEquals(LowMemoryMode.AUTO, settings.readLowMemoryMode())
      assertFalse(settings.readAutoHibernateIdle(defaultValue = true))
    } finally {
      Files.walk(root.toPath()).use { paths ->
        paths.sorted(Comparator.reverseOrder()).forEach { path -> Files.deleteIfExists(path) }
      }
    }
  }
}
