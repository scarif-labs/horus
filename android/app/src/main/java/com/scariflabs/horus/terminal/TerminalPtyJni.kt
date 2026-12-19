package com.scariflabs.horus.terminal

import java.io.File

/**
 * JNI surface of the app-owned PTY helper (cpp/terminal_pty.c). All native
 * methods return errno-encoded failures; the Kotlin wrapper converts them to
 * exceptions so the supervisor deals only in outcomes. Raw-fd I/O also lives
 * in the helper because android.system.Os speaks FileDescriptor, not ints.
 */
object TerminalPtyJni {
  init {
    System.loadLibrary("horus_pty")
  }

  /** Returns {pid, master_fd}; on failure {-(errno), -1}. */
  external fun createSubprocess(
    argv: Array<String>,
    cwd: String?,
    environment: Array<String>,
    rows: Int,
    columns: Int,
  ): IntArray

  /** TIOCSWINSZ on the pty master; 0 on success, -(errno) on failure. */
  external fun setWindowSize(masterFd: Int, rows: Int, columns: Int): Int

  /**
   * Blocking waitpid for one direct child. Decoded by
   * [TerminalSessionContract.decodeExitStatus]; -(1000 + errno) on failure.
   */
  external fun waitFor(pid: Int): Int

  /** close(2); 0 on success, -(errno) on failure. */
  external fun closeFd(fd: Int): Int

  /** Polling read; 0 timeout, >0 byte count, -1 EOF, -(errno) on failure. */
  external fun readMaster(masterFd: Int, buffer: ByteArray): Int

  /** Polling write; 0 not-ready, >0 accepted byte count, -(errno) on failure. */
  external fun writeMaster(masterFd: Int, buffer: ByteArray, offset: Int, count: Int): Int

  /* ========================================================================= */
  /* libghostty-vt Native Terminal Engine Integration                          */
  /* ========================================================================= */

  /** Creates a native terminal engine instance; returns pointer as Long (0 on failure). */
  external fun nativeEngineCreate(cols: Int, rows: Int, masterFd: Int): Long

  /** Destroys the native terminal engine instance. */
  external fun nativeEngineDestroy(handle: Long)

  /** Resizes the native terminal engine and updates masterFd if >= 0. */
  external fun nativeEngineResize(handle: Long, cols: Int, rows: Int, cellWidthPx: Int, cellHeightPx: Int): Int

  /** Full reset of the native terminal engine (RIS). */
  external fun nativeEngineReset(handle: Long): Int

  /** Returns true if synchronized output (mode 2026) is active. */
  external fun nativeEngineIsSynchronizedOutput(handle: Long): Boolean

  /** Feeds VT bytes into the engine; returns any auto-replies generated. */
  external fun nativeEngineFeed(handle: Long, bytes: ByteArray, offset: Int, count: Int): ByteArray?

  /**
   * Updates render state and packs the viewport and its overscan rows into
   * outDirectBuffer. Clean rows are written without cells unless [forceCells].
   * Returns [status, requiredCapacity, totalRows, dirtyMode].
   */
  external fun nativeEngineSyncRender(handle: Long, outDirectBuffer: java.nio.ByteBuffer, forceCells: Boolean): IntArray

  /**
   * Follows the active area ([toBottom]) or puts screen row [row] at the top
   * of the viewport, and captures [above]/[below] rows around it.
   */
  external fun nativeEngineSetViewport(handle: Long, toBottom: Boolean, row: Long, above: Int, below: Int): Int

  /** Selects the word at a screen cell; returns its {startX, startY, endX, endY}, or null when there is no word. */
  external fun nativeEngineSelectWord(handle: Long, x: Int, y: Int): IntArray?

  /** Selects between two screen cells, both included. */
  external fun nativeEngineSelectRange(handle: Long, x0: Int, y0: Int, x1: Int, y1: Int): Boolean

  /** Selects all of the screen and scrollback. */
  external fun nativeEngineSelectAll(handle: Long): Boolean

  external fun nativeEngineClearSelection(handle: Long)

  /** The selection's {startX, startY, endX, endY} in screen rows, inclusive, or null. */
  external fun nativeEngineSelectionBounds(handle: Long): IntArray?

  /** The selected text, or null when nothing is selected. */
  external fun nativeEngineSelectionText(handle: Long): String?

  /** Polls any OSC 52 clipboard content written by the program. */
  external fun nativeEnginePollClipboard(handle: Long): String?

  /** The OSC 0/2 window title if it changed since the last poll ("" when cleared), else null. */
  external fun nativeEnginePollTitle(handle: Long): String?

  /** Encodes key event per terminal modes; returns escape bytes. */
  external fun nativeEngineEncodeKey(handle: Long, key: Int, mods: Int, action: Int, text: String?): ByteArray?

  /**
   * Encodes a physical key press per terminal modes: [text] is its character
   * without Ctrl/Alt (null for none), [consumedMods] the modifiers that made
   * it, [unshifted] its unshifted code point or 0. Returns the bytes to send.
   */
  external fun nativeEngineEncodeKeyEvent(
    handle: Long,
    key: Int,
    mods: Int,
    consumedMods: Int,
    unshifted: Int,
    action: Int,
    text: String?,
  ): ByteArray?

  /** Encodes mouse event per terminal modes; returns escape bytes. */
  external fun nativeEngineEncodeMouse(handle: Long, x: Float, y: Float, button: Int, action: Int, mods: Int): ByteArray?

  /** Encodes paste data per terminal modes (bracketed paste). */
  external fun nativeEngineEncodePaste(handle: Long, text: String): ByteArray

  /** Encodes focus gained/lost (CSI I / CSI O) when mode 1004 is enabled, else null. */
  external fun nativeEngineEncodeFocus(handle: Long, focused: Boolean): ByteArray?

  /** Sets or clears the scrollback search query; returns {totalMatches, selectedIndex, selectedStartRow}. */
  external fun nativeEngineSearchSet(handle: Long, query: String?): IntArray?

  /** Steps to the next (older) or previous (newer) match; returns {totalMatches, selectedIndex, selectedStartRow}. */
  external fun nativeEngineSearchStep(handle: Long, older: Boolean): IntArray?

  /** Returns {total, selectedIndex, count, [startX, startY, endX, endY, isSelected]...} for [minRow..maxRow], or null. */
  external fun nativeEngineSearchSnapshot(handle: Long, minRow: Int, maxRow: Int): IntArray?

  /** Formats terminal contents as plain text (unwrap, trim). */
  external fun nativeEngineGetFormattedText(handle: Long, unwrap: Boolean, trim: Boolean): String?

  /** Retrieves the OSC 8 hyperlink URI at [col] of screen row [row] (0 is the top of the scrollback). */
  external fun nativeEngineGetHyperlink(handle: Long, col: Int, row: Int): String?

  /** Unicode codepoint display width (0, 1, or 2). */
  external fun nativeUnicodeWidth(codePoint: Int): Int

  /** Grapheme cluster display width. */
  external fun nativeGraphemeWidth(text: String): Int

  /** Active allocated bytes in the custom GhosttyAllocator. */
  external fun nativeAllocatedBytes(): Long

  /** Active allocated blocks in the custom GhosttyAllocator. */
  external fun nativeAllocatedBlocks(): Long

  /** Sets an optional allocation failure cap in bytes (0 = unconstrained). */
  external fun nativeSetAllocationFailureCap(capBytes: Long)

  /** Resets peak and lifetime counters in the custom GhosttyAllocator. */
  external fun nativeResetAllocatorStats()

  /** Sets a terminal mode explicitly (e.g. mode 2027 grapheme clustering). */
  external fun nativeSetMode(handle: Long, modeNum: Int, ansi: Boolean, value: Boolean): Boolean

  /** Sets the scrollback byte limit for this terminal instance. */
  external fun nativeEngineSetScrollbackLimit(handle: Long, maxBytes: Long): Boolean

  /** Returns the monotonic activity token used to avoid redundant compression passes. */
  external fun nativeEngineCompressionActivity(handle: Long): Long

  /** Compresses eligible scrollback pages (0=unsupported, 1=pending, 2=complete). */
  external fun nativeEngineCompress(handle: Long, full: Boolean): Int

  /** Total resident scrollback + image bytes tracked by libghostty-vt for this engine. */
  external fun nativeEngineMemoryUsageBytes(handle: Long): Long
}

/** Raised when a PTY backend call fails; `errno` is preserved for evidence. */
class PtyBackendException(
  val operation: String,
  val errno: Int,
  detail: String,
) : IllegalStateException("$operation failed: errno=$errno ($detail)")

/**
 * The PTY process boundary the supervisor talks to. Kept as an interface so
 * JVM unit tests drive the supervisor deterministically with a fake while
 * production uses [JniPtyBackend] over the app-owned helper.
 */
interface PtyBackend {
  data class SpawnedProcess(val pid: Int, val masterFd: Int)

  /** Spawns argv[0] in a fresh session with a real controlling terminal. */
  fun createSubprocess(
    argv: List<String>,
    cwd: File?,
    environment: List<String>,
    rows: Int,
    columns: Int,
  ): SpawnedProcess

  fun setWindowSize(masterFd: Int, rows: Int, columns: Int)

  /** Blocking read on the pty master; returns -1 on EOF, >= 0 byte count. */
  fun read(masterFd: Int, buffer: ByteArray): Int

  /** Writes up to count bytes; returns the byte count accepted. */
  fun write(masterFd: Int, bytes: ByteArray, offset: Int, count: Int): Int

  /** Blocking waitpid for the direct child; returns the encoded wait status. */
  fun waitFor(pid: Int): Int

  fun close(masterFd: Int)
}

/** Production backend over [TerminalPtyJni]; every fd operation stays in the helper. */
class JniPtyBackend : PtyBackend {

  override fun createSubprocess(
    argv: List<String>,
    cwd: File?,
    environment: List<String>,
    rows: Int,
    columns: Int,
  ): PtyBackend.SpawnedProcess {
    val result = TerminalPtyJni.createSubprocess(
      argv.toTypedArray(),
      cwd?.absolutePath,
      environment.toTypedArray(),
      rows,
      columns,
    )
    val pid = result.getOrElse(0) { -1 }
    val masterFd = result.getOrElse(1) { -1 }
    if (pid <= 0 || masterFd < 0) {
      throw PtyBackendException("createSubprocess", -pid, "cannot spawn ${argv.firstOrNull() ?: "?"}")
    }
    return PtyBackend.SpawnedProcess(pid = pid, masterFd = masterFd)
  }

  override fun setWindowSize(masterFd: Int, rows: Int, columns: Int) {
    val code = TerminalPtyJni.setWindowSize(masterFd, rows, columns)
    if (code != 0) throw PtyBackendException("setWindowSize", -code, "TIOCSWINSZ failed")
  }

  override fun read(masterFd: Int, buffer: ByteArray): Int {
    val result = TerminalPtyJni.readMaster(masterFd, buffer)
    if (result >= 0 || result == -1) return result
    throw PtyBackendException("read", -result, "pty master read failed")
  }

  override fun write(masterFd: Int, bytes: ByteArray, offset: Int, count: Int): Int {
    val result = TerminalPtyJni.writeMaster(masterFd, bytes, offset, count)
    if (result >= 0) return result
    throw PtyBackendException("write", -result, "pty master write failed")
  }

  override fun waitFor(pid: Int): Int = TerminalPtyJni.waitFor(pid)

  override fun close(masterFd: Int) {
    TerminalPtyJni.closeFd(masterFd)
  }
}
