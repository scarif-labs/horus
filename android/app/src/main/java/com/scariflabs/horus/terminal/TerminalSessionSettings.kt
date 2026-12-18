package com.scariflabs.horus.terminal

import java.io.File
import java.nio.file.Files
import org.json.JSONObject

/**
 * Small cross-process setting store for the user-facing concurrent-session
 * limit, terminal engine, and guest zsh theme. The service and the React
 * Native process do not share a reliable SharedPreferences cache, so reads
 * are fresh and writes replace the file atomically. The file contains no
 * credentials or terminal data.
 */
class TerminalSessionSettings(
  private val file: File,
) {

  @Synchronized
  fun readLimit(defaultLimit: Int = TerminalSessionContract.DEFAULT_ACTIVE_SESSIONS): Int {
    val safeDefault = defaultLimit.takeIf(TerminalSessionContract::isValidActiveSessionLimit)
      ?: TerminalSessionContract.DEFAULT_ACTIVE_SESSIONS
    if (Files.isSymbolicLink(file.toPath()) || !file.isFile || file.length() > MAX_FILE_BYTES) {
      return safeDefault
    }
    val value = runCatching {
      when (val raw = JSONObject(file.readText(Charsets.UTF_8)).opt(KEY_LIMIT)) {
        is Int -> raw
        is Long -> raw.takeIf { it in Int.MIN_VALUE.toLong()..Int.MAX_VALUE.toLong() }?.toInt()
        else -> null
      }
    }.getOrNull()
    return value?.takeIf(TerminalSessionContract::isValidActiveSessionLimit) ?: safeDefault
  }

  @Synchronized
  fun readLowMemoryMode(): LowMemoryMode {
    if (Files.isSymbolicLink(file.toPath()) || !file.isFile || file.length() > MAX_FILE_BYTES) {
      return LowMemoryMode.DEFAULT
    }
    val value = runCatching {
      val json = JSONObject(file.readText(Charsets.UTF_8))
      if (json.has(KEY_LOW_MEMORY_MODE)) json.getString(KEY_LOW_MEMORY_MODE) else null
    }.getOrNull()
    return LowMemoryMode.fromId(value)
  }

  @Synchronized
  fun writeLowMemoryMode(mode: LowMemoryMode): Boolean = update { it.put(KEY_LOW_MEMORY_MODE, mode.id) }

  @Synchronized
  fun readAutoHibernateIdle(defaultValue: Boolean = true): Boolean {
    if (Files.isSymbolicLink(file.toPath()) || !file.isFile || file.length() > MAX_FILE_BYTES) {
      return defaultValue
    }
    return runCatching {
      val json = JSONObject(file.readText(Charsets.UTF_8))
      if (json.has(KEY_AUTO_HIBERNATE_IDLE)) json.getBoolean(KEY_AUTO_HIBERNATE_IDLE) else defaultValue
    }.getOrDefault(defaultValue)
  }

  @Synchronized
  fun writeAutoHibernateIdle(enabled: Boolean): Boolean = update { it.put(KEY_AUTO_HIBERNATE_IDLE, enabled) }

  @Synchronized
  fun readEngineBackend(): TerminalEngineBackend {
    if (Files.isSymbolicLink(file.toPath()) || !file.isFile || file.length() > MAX_FILE_BYTES) {
      return TerminalEngineBackend.LIBGHOSTTY
    }
    val value = runCatching {
      val json = JSONObject(file.readText(Charsets.UTF_8))
      if (json.has(KEY_ENGINE_BACKEND)) json.getString(KEY_ENGINE_BACKEND) else null
    }.getOrNull()
    return TerminalEngineBackend.fromName(value)
  }

  @Synchronized
  fun writeEngineBackend(backend: TerminalEngineBackend): Boolean = update { it.put(KEY_ENGINE_BACKEND, backend.name) }

  @Synchronized
  fun writeLimit(limit: Int): Boolean {
    if (!TerminalSessionContract.isValidActiveSessionLimit(limit)) return false
    return update { it.put(KEY_LIMIT, limit) }
  }

  @Synchronized
  fun readZshTheme(): ZshTheme {
    if (Files.isSymbolicLink(file.toPath()) || !file.isFile || file.length() > MAX_FILE_BYTES) return ZshTheme.DEFAULT
    val value = runCatching { JSONObject(file.readText(Charsets.UTF_8)).optString(KEY_ZSH_THEME) }.getOrNull()
    return ZshTheme.fromId(value) ?: ZshTheme.DEFAULT
  }

  @Synchronized
  fun writeZshTheme(theme: ZshTheme): Boolean = update { it.put(KEY_ZSH_THEME, theme.id) }

  /** Rewrites the file atomically, keeping the keys [change] leaves alone. */
  private fun update(change: (JSONObject) -> Unit): Boolean {
    val parent = file.parentFile ?: return false
    if (Files.isSymbolicLink(parent.toPath())) return false
    if (!parent.isDirectory && !parent.mkdirs() && !parent.isDirectory) return false
    if (Files.isSymbolicLink(file.toPath())) return false
    val temporary = File(parent, ".${file.name}.tmp")
    if (Files.isSymbolicLink(temporary.toPath())) return false
    return runCatching {
      val json = if (file.isFile) {
        runCatching { JSONObject(file.readText(Charsets.UTF_8)) }.getOrDefault(JSONObject())
      } else {
        JSONObject()
      }
      change(json)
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

  private companion object {
    const val KEY_LIMIT = "maxConcurrentSessions"
    const val KEY_ENGINE_BACKEND = "vtEngineBackend"
    const val KEY_ZSH_THEME = "zshTheme"
    const val KEY_LOW_MEMORY_MODE = "lowMemoryMode"
    const val KEY_AUTO_HIBERNATE_IDLE = "autoHibernateIdle"
    const val MAX_FILE_BYTES = 4096L
  }
}
