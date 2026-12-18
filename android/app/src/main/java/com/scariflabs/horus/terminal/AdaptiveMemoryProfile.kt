package com.scariflabs.horus.terminal

import android.app.ActivityManager
import android.content.Context

/**
 * User-configurable memory profile stored cross-process so both the UI
 * process (scrollback caps, admission warnings, App Nap) and the `:terminal`
 * process (guest Bun/JSC/mimalloc/glibc/agent launch env) stay in sync.
 */
enum class LowMemoryMode(val id: String) {
  AUTO("auto"),
  ON("on"),
  OFF("off");

  companion object {
    val DEFAULT = AUTO

    fun fromId(value: String?): LowMemoryMode =
      entries.firstOrNull { it.id == value } ?: DEFAULT
  }
}

enum class MemoryTier {
  /** <= 3 GiB RAM (e.g. 2 GB budget phones like Realme C1). */
  ULTRA_LOW,
  /** > 3 GiB and <= 6 GiB RAM (mid-range 4-6 GB devices). */
  MID_LOW,
  /** > 6 GiB RAM (8+ GB flagships). */
  HIGH,
}

/**
 * Pure, testable RAM-tiered runtime optimization policy for PRoot guest
 * processes (Claude Code, OpenCode, Codex, zsh, and child build tools) and
 * native terminal buffers.
 */
data class AdaptiveMemoryProfile(
  val totalMemoryBytes: Long,
  val mode: LowMemoryMode = LowMemoryMode.AUTO,
) {
  val tier: MemoryTier = when (mode) {
    LowMemoryMode.OFF -> MemoryTier.HIGH
    LowMemoryMode.ON -> if (totalMemoryBytes in 1L..FOUR_GIB) MemoryTier.ULTRA_LOW else MemoryTier.MID_LOW
    LowMemoryMode.AUTO -> when {
      totalMemoryBytes <= 0L -> MemoryTier.MID_LOW
      totalMemoryBytes <= THREE_GIB -> MemoryTier.ULTRA_LOW
      totalMemoryBytes <= SIX_GIB -> MemoryTier.MID_LOW
      else -> MemoryTier.HIGH
    }
  }

  val isLowMemoryActive: Boolean
    get() = tier != MemoryTier.HIGH

  fun defaultMaxConcurrentSessions(): Int = when (tier) {
    MemoryTier.ULTRA_LOW -> 1
    MemoryTier.MID_LOW, MemoryTier.HIGH -> TerminalSessionContract.DEFAULT_ACTIVE_SESSIONS
  }

  fun defaultAutoHibernateIdle(): Boolean = tier != MemoryTier.HIGH

  fun scrollbackMaxBytes(): Long = when (tier) {
    MemoryTier.ULTRA_LOW -> 4L * ONE_MIB
    MemoryTier.MID_LOW -> 6L * ONE_MIB
    MemoryTier.HIGH -> 10L * ONE_MIB
  }

  /** Approximate steady+startup anonymous RAM budget needed to launch a target. */
  fun estimatedLaunchBytes(toolchainTarget: String?): Long = when (toolchainTarget) {
    TerminalRuntimeContract.TOOLCHAIN_TARGET_CLAUDE,
    TerminalRuntimeContract.TOOLCHAIN_TARGET_OPENCODE,
    -> if (isLowMemoryActive) 380L * ONE_MIB else 560L * ONE_MIB
    TerminalRuntimeContract.TOOLCHAIN_TARGET_CODEX -> 180L * ONE_MIB
    else -> 48L * ONE_MIB
  }

  /**
   * Builds guest allocator, GC, thread-pool, and harness environment knobs.
   *
   * Measured baseline (OpenCode 1.19.6 / Bun 1.4.4):
   *   default: 813-824 MB peak anon -> 552-559 MB steady
   *   BUN_OPTIONS=--smol + BUN_JSC_forceRAMSize=256 MiB + MIMALLOC_PURGE_DELAY=0:
   *   383-393 MB peak anon (~50%+ reduction) -> 329-367 MB steady.
   */
  fun guestEnvironment(toolchainTarget: String? = null): List<String> = buildList {
    // Always return purged pages via MADV_DONTNEED so Linux immediately drops
    // RssAnon and lowers oom_score instead of holding MADV_FREE pages.
    add("MIMALLOC_PURGE_DECOMMITS=1")
    // Bound glibc per-thread malloc arenas on Debian (default is 8 * cores = 64 arenas).
    add("MALLOC_ARENA_MAX=2")

    when (tier) {
      MemoryTier.ULTRA_LOW -> {
        add("BUN_OPTIONS=--smol")
        add("BUN_JSC_forceRAMSize=$JSC_RAM_256_MIB")
        add("BUN_JSC_numberOfGCMarkers=1")
        add("MIMALLOC_PURGE_DELAY=0")
        add("MIMALLOC_SEGMENT_CACHE=0")
        add("MIMALLOC_ARENA_EAGER_COMMIT=0")
        add("MALLOC_TRIM_THRESHOLD_=65536")
        add("MALLOC_MMAP_THRESHOLD_=65536")
        add("NODE_OPTIONS=--max-old-space-size=256")
        add("UV_THREADPOOL_SIZE=2")
        add("TOKIO_WORKER_THREADS=2")
        add("RAYON_NUM_THREADS=2")
        add("GOMAXPROCS=2")
        add("GOMEMLIMIT=256MiB")
        add("MAKEFLAGS=-j2")
        add("CARGO_BUILD_JOBS=2")
      }
      MemoryTier.MID_LOW -> {
        add("BUN_OPTIONS=--smol")
        add("BUN_JSC_forceRAMSize=$JSC_RAM_384_MIB")
        add("BUN_JSC_numberOfGCMarkers=2")
        add("MIMALLOC_PURGE_DELAY=0")
        add("MALLOC_TRIM_THRESHOLD_=65536")
        add("NODE_OPTIONS=--max-old-space-size=384")
        add("UV_THREADPOOL_SIZE=2")
        add("TOKIO_WORKER_THREADS=2")
        add("RAYON_NUM_THREADS=2")
        add("GOMAXPROCS=2")
        add("GOMEMLIMIT=384MiB")
        add("MAKEFLAGS=-j2")
        add("CARGO_BUILD_JOBS=2")
      }
      MemoryTier.HIGH -> {
        // Gentle purge prevents long-session RSS creep without slowing bursts.
        add("MIMALLOC_PURGE_DELAY=10")
        add("UV_THREADPOOL_SIZE=4")
      }
    }

    // Harness-specific lean knobs: prevent silent 200 MB background auto-updates,
    // heavy LSP server spawns, and unbounded transcript/bash-output bloat.
    val isClaudeOrShell = toolchainTarget == null ||
      toolchainTarget == TerminalRuntimeContract.TOOLCHAIN_TARGET_CLAUDE ||
      toolchainTarget == TerminalRuntimeContract.TOOLCHAIN_TARGET_SHELL
    val isOpenCodeOrShell = toolchainTarget == null ||
      toolchainTarget == TerminalRuntimeContract.TOOLCHAIN_TARGET_OPENCODE ||
      toolchainTarget == TerminalRuntimeContract.TOOLCHAIN_TARGET_SHELL

    if (isClaudeOrShell && isLowMemoryActive) {
      add("DISABLE_AUTOUPDATER=1")
      add("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1")
      add("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=${if (tier == MemoryTier.ULTRA_LOW) 65 else 75}")
      add("BASH_MAX_OUTPUT_LENGTH=${if (tier == MemoryTier.ULTRA_LOW) 20000 else 30000}")
      if (tier == MemoryTier.ULTRA_LOW) {
        add("CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1")
        add("CLAUDE_CODE_DISABLE_1M_CONTEXT=1")
      }
    }

    if (isOpenCodeOrShell && isLowMemoryActive) {
      add("OPENCODE_DISABLE_AUTOUPDATE=true")
      add("OPENCODE_DISABLE_LSP_DOWNLOAD=true")
      if (tier == MemoryTier.ULTRA_LOW) {
        add("OPENCODE_DISABLE_DEFAULT_PLUGINS=true")
      }
    }
  }

  companion object {
    const val ONE_MIB = 1024L * 1024L
    const val ONE_GIB = 1024L * ONE_MIB
    const val THREE_GIB = 3L * ONE_GIB
    const val FOUR_GIB = 4L * ONE_GIB
    const val SIX_GIB = 6L * ONE_GIB
    const val JSC_RAM_256_MIB = 256L * ONE_MIB
    const val JSC_RAM_384_MIB = 384L * ONE_MIB

    /** Safe JVM-test default representing a typical mid-range 4 GiB Android device. */
    val DEFAULT = AdaptiveMemoryProfile(totalMemoryBytes = FOUR_GIB, mode = LowMemoryMode.AUTO)

    fun fromContext(context: Context, mode: LowMemoryMode = LowMemoryMode.AUTO): AdaptiveMemoryProfile {
      val totalMem = readDeviceTotalMemoryBytes(context)
      return AdaptiveMemoryProfile(totalMemoryBytes = totalMem, mode = mode)
    }

    fun readDeviceTotalMemoryBytes(context: Context): Long = runCatching {
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return@runCatching 0L
      val info = ActivityManager.MemoryInfo()
      am.getMemoryInfo(info)
      info.totalMem.coerceAtLeast(0L)
    }.getOrDefault(0L)

    fun readDeviceAvailableMemoryBytes(context: Context): Long = runCatching {
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return@runCatching 0L
      val info = ActivityManager.MemoryInfo()
      am.getMemoryInfo(info)
      info.availMem.coerceAtLeast(0L)
    }.getOrDefault(0L)
  }
}
