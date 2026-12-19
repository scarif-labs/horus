package com.scariflabs.horus.terminal

import java.nio.charset.StandardCharsets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** Scrolling, selection and frame reuse on the libghostty engine. */
class NativeTerminalViewportTest {
  private fun lines(from: Int, count: Int): ByteArray =
    (from until from + count).joinToString("") { "line $it\r\n" }.toByteArray(StandardCharsets.UTF_8)

  private fun NativeTerminalEngine.FrameRow.string(): String = text.joinToString("").trimEnd()

  private fun NativeTerminalEngine.Frame.rowText(screenRow: Int): String? =
    lines.getOrNull(frameRow(screenRow))?.string()

  @Test
  fun aScrolledBackViewStaysOnItsTextWhileOutputArrives() {
    val engine = NativeTerminalEngine("s-pinned", 5, 20) { _, _ -> }
    try {
      assertTrue(engine.enqueue(1L, lines(0, 30)))
      awaitFrame(engine) { it.totalRows >= 30 }
      engine.setViewport(follow = false, topRow = 5, above = 5, below = 5)
      val pinned = awaitFrame(engine) { !it.followingActive && it.viewportTop == 5 }
      assertEquals("line 5", pinned.rowText(5))
      assertEquals("line 0", pinned.rowText(0))
      assertEquals(15, pinned.lines.size)

      assertTrue(engine.enqueue(2L, lines(30, 40)))
      val later = awaitFrame(engine) { it.totalRows >= 70 }
      assertEquals(5, later.viewportTop)
      assertEquals("line 5", later.rowText(5))
    } finally {
      engine.close()
    }
  }

  @Test
  fun followingShowsTheActiveScreen() {
    val engine = NativeTerminalEngine("s-follow", 5, 20) { _, _ -> }
    try {
      assertTrue(engine.enqueue(1L, lines(0, 30)))
      engine.setViewport(follow = false, topRow = 0, above = 0, below = 0)
      awaitFrame(engine) { it.viewportTop == 0 && it.totalRows >= 30 }
      engine.setViewport(follow = true, topRow = 0, above = 2, below = 0)
      val following = awaitFrame(engine) { it.followingActive }
      assertEquals(following.activeTop, following.viewportTop)
      assertEquals(2, following.overscanAbove)
      assertEquals(following.rows + 2, following.lines.size)
      // The active screen ends with the cursor's blank line under "line 29".
      assertEquals("line 29", following.rowText(following.activeTop + following.rows - 2))
    } finally {
      engine.close()
    }
  }

  @Test
  fun aSelectionMovesWithItsTextAndCopies() {
    val engine = NativeTerminalEngine("s-select", 5, 30) { _, _ -> }
    try {
      assertTrue(engine.enqueue(1L, "say hello world\r\n".toByteArray(StandardCharsets.UTF_8)))
      val frame = awaitFrame(engine) { it.lines.any { row -> row.string() == "say hello world" } }
      val row = frame.screenRow(frame.lines.indexOfFirst { it.string() == "say hello world" })
      val word = engine.selectWord(column = 6, screenRow = row)
      assertNotNull(word)
      assertEquals(listOf(4, row, 8, row), word!!.toList())
      assertEquals("hello", engine.selectionText())
      val selected = awaitFrame(engine) { it.selection != null }
      val index = selected.frameRow(row)
      assertEquals(4, selected.selection!![index * 2])
      assertEquals(9, selected.selection!![index * 2 + 1])
      assertEquals(listOf(4, row, 8, row), selected.selectionBounds?.toList())

      // Between words, the nearest word is taken; on a blank line, the cell.
      assertEquals(listOf(4, row, 8, row), engine.selectWord(column = 3, screenRow = row)!!.toList())
      assertEquals(listOf(25, row, 25, row), engine.selectWord(column = 25, screenRow = row)!!.toList())
      engine.selectWord(column = 6, screenRow = row)

      // Extend to "world", then push the text up into scrollback.
      assertTrue(engine.selectRange(4, row, 14, row))
      assertEquals("hello world", engine.selectionText())
      assertTrue(engine.enqueue(2L, lines(0, 12)))
      awaitFrame(engine) { it.totalRows >= 13 }
      assertEquals("hello world", engine.selectionText())

      engine.clearSelection()
      assertNull(engine.selectionText())
      val cleared = awaitFrame(engine) { it.selection == null }
      assertNull(cleared.selectionBounds)
    } finally {
      engine.close()
    }
  }

  @Test
  fun aWordEndsAtAnUnwrittenCell() {
    val engine = NativeTerminalEngine("s-select-gap", 4, 30) { _, _ -> }
    try {
      // Write "Run", skip a cell without writing it, then "/connect".
      assertTrue(engine.enqueue(1L, "Run\u001b[5G/connect".toByteArray(StandardCharsets.UTF_8)))
      val frame = awaitFrame(engine) { it.lines.any { row -> row.text[4] == "/" } }
      val row = frame.screenRow(frame.lines.indexOfFirst { it.text[4] == "/" })
      assertEquals(listOf(4, row, 11, row), engine.selectWord(column = 6, screenRow = row)!!.toList())
      assertEquals("/connect", engine.selectionText())
      assertEquals(listOf(4, row, 11, row), engine.selectWord(column = 3, screenRow = row)!!.toList())
    } finally {
      engine.close()
    }
  }

  @Test
  fun selectAllCoversTheScrollback() {
    val engine = NativeTerminalEngine("s-select-all", 4, 20) { _, _ -> }
    try {
      assertTrue(engine.enqueue(1L, lines(0, 20)))
      awaitFrame(engine) { it.totalRows >= 20 }
      assertTrue(engine.selectAll())
      val text = engine.selectionText()!!
      assertTrue(text, text.startsWith("line 0\n"))
      assertTrue(text, text.contains("line 19"))
    } finally {
      engine.close()
    }
  }

  @Test
  fun unchangedRowsAreReusedAcrossFrames() {
    val engine = NativeTerminalEngine("s-reuse", 5, 20) { _, _ -> }
    try {
      assertTrue(engine.enqueue(1L, "one\r\ntwo\r\nthree".toByteArray(StandardCharsets.UTF_8)))
      val first = awaitFrame(engine) { it.lines.any { row -> row.string() == "three" } }
      assertTrue(engine.enqueue(2L, "!".toByteArray(StandardCharsets.UTF_8)))
      val second = awaitFrame(engine) { it.lines.any { row -> row.string() == "three!" } }
      val oneBefore = first.lines.first { it.string() == "one" }
      val oneAfter = second.lines.first { it.string() == "one" }
      assertSame(oneBefore, oneAfter)
      assertFalse(second.lines.any { it.string() == "three" })
    } finally {
      engine.close()
    }
  }

  @Test
  fun theCursorIsHiddenWhenScrolledAwayFromIt() {
    val engine = NativeTerminalEngine("s-cursor", 4, 20) { _, _ -> }
    try {
      assertTrue(engine.enqueue(1L, lines(0, 20)))
      awaitFrame(engine) { it.cursorVisible && it.totalRows >= 20 }
      engine.setViewport(follow = false, topRow = 0, above = 0, below = 0)
      val scrolled = awaitFrame(engine) { it.viewportTop == 0 && !it.followingActive }
      assertFalse(scrolled.cursorVisible)
      assertEquals(-1, scrolled.cursorRow)
    } finally {
      engine.close()
    }
  }

  @Test
  fun colorSchemeAndXtversionQueriesAnswerNatively() {
    val replies = StringBuilder()
    val engine = NativeTerminalEngine("s-queries", 4, 20) { _, bytes ->
      synchronized(replies) { replies.append(String(bytes, StandardCharsets.UTF_8)) }
    }
    try {
      assertTrue(engine.enqueue(1L, "\u001b[?996n\u001b[>q".toByteArray(StandardCharsets.UTF_8)))
      val deadline = System.nanoTime() + 5_000_000_000L
      while (System.nanoTime() < deadline) {
        val text = synchronized(replies) { replies.toString() }
        if (text.contains("\u001b[?997;1n") && text.contains("Horus (libghostty-vt)")) break
        Thread.sleep(5L)
      }
      val text = synchronized(replies) { replies.toString() }
      assertTrue("expected dark scheme reply, got: $text", text.contains("\u001b[?997;1n"))
      assertTrue("expected Horus XTVERSION reply, got: $text", text.contains("\u001bP>|Horus (libghostty-vt)\u001b\\"))
    } finally {
      engine.close()
    }
  }

  @Test
  fun cursorBlinkingColorAndSplitUtf8PropagateInFrame() {
    val engine = NativeTerminalEngine("s-cursor-style", 4, 20) { _, _ -> }
    try {
      // DECSCUSR 1 = blinking block, OSC 12 sets cursor color, plus a 4-byte emoji split across chunks.
      val rocket = "\uD83D\uDE80".toByteArray(StandardCharsets.UTF_8)
      assertTrue(engine.enqueue(1L, "\u001b[1 q\u001b]12;#80eb12\u0007".toByteArray(StandardCharsets.UTF_8) + rocket.copyOfRange(0, 2)))
      assertTrue(engine.enqueue(2L, rocket.copyOfRange(2, 4)))
      val blinking = awaitFrame(engine) { it.cursorBlinking && it.cursorColor == 0xFF80EB12.toInt() && it.lines.any { row -> row.text[0] == "\uD83D\uDE80" } }
      assertTrue(blinking.cursorBlinking)
      assertEquals(0xFF80EB12.toInt(), blinking.cursorColor)

      // DECSCUSR 2 = steady block.
      assertTrue(engine.enqueue(3L, "\u001b[2 q".toByteArray(StandardCharsets.UTF_8)))
      val steady = awaitFrame(engine) { !it.cursorBlinking }
      assertFalse(steady.cursorBlinking)
    } finally {
      engine.close()
    }
  }

  @Test
  fun boxDrawingCatalogHandlesCommonTuiGlyphsAndFallsBackCleanly() {
    for (ch in listOf('─', '━', '│', '┃', '┌', '┐', '└', '┘', '╭', '╮', '╯', '╰', '├', '┤', '┬', '┴', '┼', '═', '║', '╔', '╗', '╚', '╝', '█', '▀', '▄', '░', '▒', '▓', '▙')) {
      assertTrue("expected native box/block drawing for $ch", TerminalBoxDrawing.canDraw(ch))
    }
    for (ch in listOf('A', ' ', '┄', '╱', '╲', '❯')) {
      assertFalse("expected font fallback for $ch", TerminalBoxDrawing.canDraw(ch))
    }
  }

  @Test
  fun oscWindowTitleReachesTheFrameAndClearsOnReset() {
    val engine = NativeTerminalEngine("s-title", 4, 30) { _, _ -> }
    try {
      assertEquals("", engine.currentFrame().title)
      assertTrue(engine.enqueue(1L, "\u001b]0;build ✓\u0007A".toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { it.title == "build ✓" }
      // A title-only change still publishes a frame.
      assertTrue(engine.enqueue(2L, "\u001b]2;vim notes.md\u001b\\".toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { it.title == "vim notes.md" }
      // RIS clears the title without a title-changed callback.
      assertTrue(engine.enqueue(3L, "\u001bcB".toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { it.title == "" && it.lines.any { row -> row.text.firstOrNull() == "B" } }
    } finally {
      engine.close()
    }
  }

  @Test
  fun underlineStylesColorsOverlineBellAndFocusReportWorkNatively() {
    val engine = NativeTerminalEngine("s-pass2", 4, 30) { _, _ -> }
    try {
      // Curly red underline, double underline, dotted, dashed, overline, and two BELs.
      val payload = "\u001b[4:3;58:2::255:64:32mC\u001b[4:2;59mD\u001b[4:4mO\u001b[4:5mS\u001b[0;53mV\u001b[0m\u0007\u0007"
      assertTrue(engine.enqueue(1L, payload.toByteArray(StandardCharsets.UTF_8)))
      val frame = awaitFrame(engine) { it.bellCount >= 2 && it.lines[0].text[4] == "V" }
      val row = frame.lines[0]
      assertEquals(NativeTerminalEngine.UNDERLINE_CURLY, row.underlineStyle(0))
      assertEquals(0xFFFF4020.toInt(), row.underlineColor?.get(0))
      assertEquals(NativeTerminalEngine.UNDERLINE_DOUBLE, row.underlineStyle(1))
      assertEquals(0, row.underlineColor?.get(1))
      assertEquals(NativeTerminalEngine.UNDERLINE_DOTTED, row.underlineStyle(2))
      assertEquals(NativeTerminalEngine.UNDERLINE_DASHED, row.underlineStyle(3))
      assertTrue(row.hasOverline(4))
      assertEquals(2, frame.bellCount)

      // Focus reporting (mode 1004): silent when off, CSI I / CSI O when on.
      assertNull(engine.encodeFocus(true))
      assertTrue(engine.enqueue(2L, "\u001b[?1004h\u001b[?1h".toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { engine.encodeFocus(true) != null }
      assertEquals("\u001b[I", String(engine.encodeFocus(true)!!, StandardCharsets.UTF_8))
      assertEquals("\u001b[O", String(engine.encodeFocus(false)!!, StandardCharsets.UTF_8))

      // DECCKM (mode 1): Up arrow encodes as SS3 A (\u001bOA) through the key encoder.
      val upBytes = engine.withNativeHandle { h ->
        TerminalPtyJni.nativeEngineEncodeKeyEvent(
          h, TerminalHardwareKeys.ghosttyKey(android.view.KeyEvent.KEYCODE_DPAD_UP), 0, 0, 0, TerminalHardwareKeys.ACTION_PRESS, null,
        )
      }
      assertEquals("\u001bOA", String(upBytes!!, StandardCharsets.UTF_8))

      // Half-page scroll queue accumulates and drains cleanly.
      engine.requestHalfPageScroll(-1)
      engine.requestHalfPageScroll(-2)
      assertEquals(-3, engine.consumeHalfPageScroll())
      assertEquals(0, engine.consumeHalfPageScroll())
    } finally {
      engine.close()
    }
  }

  @Test
  fun osc94ProgressReportAndScrollbackSearchWorkNatively() {
    val engine = NativeTerminalEngine("s-pass3", 5, 30) { _, _ -> }
    try {
      // OSC 9;4 progress states: SET 42%, ERROR 80%, INDETERMINATE, REMOVE.
      assertTrue(engine.enqueue(1L, "\u001b]9;4;1;42\u0007alpha one\r\n".toByteArray(StandardCharsets.UTF_8)))
      val setFrame = awaitFrame(engine) { it.progressState == NativeTerminalEngine.PROGRESS_SET && it.progressPercent == 42 }
      assertEquals(NativeTerminalEngine.PROGRESS_SET, setFrame.progressState)
      assertEquals(42, setFrame.progressPercent)

      assertTrue(engine.enqueue(2L, "\u001b]9;4;2;80\u0007".toByteArray(StandardCharsets.UTF_8)))
      val errFrame = awaitFrame(engine) { it.progressState == NativeTerminalEngine.PROGRESS_ERROR && it.progressPercent == 80 }
      assertEquals(80, errFrame.progressPercent)

      assertTrue(engine.enqueue(3L, "\u001b]9;4;3\u0007".toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { it.progressState == NativeTerminalEngine.PROGRESS_INDETERMINATE }

      assertTrue(engine.enqueue(4L, "\u001b]9;4;0\u0007".toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { it.progressState == NativeTerminalEngine.PROGRESS_NONE }

      // Push 20 lines with 3 case-insensitive "NEEDLE" occurrences across scrollback and active screen.
      val sb = StringBuilder()
      for (i in 0 until 20) {
        if (i == 2) sb.append("top NEEDLE match\r\n")
        else if (i == 10) sb.append("mid needle match\r\n")
        else if (i == 18) sb.append("bot Needle match\r\n")
        else sb.append("filler row $i\r\n")
      }
      assertTrue(engine.enqueue(5L, sb.toString().toByteArray(StandardCharsets.UTF_8)))
      awaitFrame(engine) { it.totalRows >= 20 }

      engine.setSearchQuery("needle")
      val found = awaitFrame(engine) { it.searchActive && it.searchTotal == 3 && it.searchIndex == 0 }
      assertEquals(3, found.searchTotal)
      assertEquals(0, found.searchIndex)
      assertTrue("expected match row in scrollback/screen", found.searchTargetRow >= 0)
      assertNotNull("visible bottom match should be packed in searchMatches", found.searchMatches)

      // Step older (index 0 -> 1 -> 2), then newer (2 -> 1).
      engine.stepSearch(older = true)
      val mid = awaitFrame(engine) { it.searchIndex == 1 }
      assertTrue(mid.searchTargetRow < found.searchTargetRow)

      engine.stepSearch(older = true)
      val oldest = awaitFrame(engine) { it.searchIndex == 2 }
      assertTrue(oldest.searchTargetRow < mid.searchTargetRow)

      engine.stepSearch(older = false)
      awaitFrame(engine) { it.searchIndex == 1 }

      // Clear search cleanly.
      engine.setSearchQuery(null)
      val cleared = awaitFrame(engine) { !it.searchActive }
      assertEquals(0, cleared.searchTotal)
      assertEquals(-1, cleared.searchIndex)
      assertNull(cleared.searchMatches)
    } finally {
      engine.close()
    }
  }

  private fun awaitFrame(
    engine: NativeTerminalEngine,
    predicate: (NativeTerminalEngine.Frame) -> Boolean,
  ): NativeTerminalEngine.Frame {
    val deadline = System.nanoTime() + 5_000_000_000L
    while (System.nanoTime() < deadline) {
      val frame = engine.currentFrame()
      if (predicate(frame)) return frame
      Thread.sleep(5L)
    }
    throw AssertionError("native terminal frame was not published before the deadline")
  }
}
