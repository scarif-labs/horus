package com.scariflabs.horus.terminal

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeEmojiJoinTest {
  /** Builds a row's text and widths; wide cells are followed by their zero-width tails. */
  private fun row(vararg cells: Pair<String, Int>): Pair<Array<String>, ByteArray> {
    val text = ArrayList<String>()
    val width = ArrayList<Byte>()
    for ((cell, cellWidth) in cells) {
      text.add(cell)
      width.add(cellWidth.toByte())
      repeat(cellWidth - 1) {
        text.add("")
        width.add(0)
      }
    }
    return text.toTypedArray() to width.toByteArray()
  }

  @Test
  fun skinToneModifierInItsOwnCellJoinsTheBaseEmoji() {
    val (text, width) = row("👍" to 2, "🏽" to 2, "x" to 1)
    assertEquals(2, NativeEmojiJoin.joinedColumn(text, width, 0, text.size))
  }

  @Test
  fun regionalIndicatorsJoinInPairs() {
    val (text, width) = row("🇫" to 2, "🇷" to 2, "🇩" to 2, "🇪" to 2)
    assertEquals(2, NativeEmojiJoin.joinedColumn(text, width, 0, text.size))
    assertEquals(6, NativeEmojiJoin.joinedColumn(text, width, 4, text.size))
  }

  @Test
  fun nonBasesClusteredCellsAndRowEndsDoNotJoin() {
    val (face, faceWidth) = row("😀" to 2, "🏽" to 2)
    assertEquals(-1, NativeEmojiJoin.joinedColumn(face, faceWidth, 0, face.size))
    val (clustered, clusteredWidth) = row("👍🏽" to 2, "🏽" to 2)
    assertEquals(-1, NativeEmojiJoin.joinedColumn(clustered, clusteredWidth, 0, clustered.size))
    val (alone, aloneWidth) = row("👍" to 2)
    assertEquals(-1, NativeEmojiJoin.joinedColumn(alone, aloneWidth, 0, alone.size))
    val (ascii, asciiWidth) = row("a" to 1, "🏽" to 2)
    assertEquals(-1, NativeEmojiJoin.joinedColumn(ascii, asciiWidth, 0, ascii.size))
  }
}
