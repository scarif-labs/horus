package com.scariflabs.horus.terminal

/**
 * Grapheme clustering (mode 2027) is off by default, so libghostty stores a
 * skin-tone modifier and each flag letter in cells of their own, the way
 * wcwidth-based shells expect. Drawn cell by cell they show as a yellow hand
 * plus a coloured square, or as two boxed letters. The renderer instead draws
 * such a pair as one string from the first cell, which lets the emoji font
 * fuse it; the grid, cursor and copied text stay as the terminal has them.
 */
internal object NativeEmojiJoin {
  fun isSkinTone(codePoint: Int): Boolean = codePoint in 0x1F3FB..0x1F3FF

  fun isRegionalIndicator(codePoint: Int): Boolean = codePoint in 0x1F1E6..0x1F1FF

  /**
   * The column of the next drawn cell when its glyph should be drawn joined
   * to the one at [column], or -1.
   */
  fun joinedColumn(text: Array<String>, width: ByteArray, column: Int, columns: Int): Int {
    val here = text[column]
    if (here.isEmpty()) return -1
    val next = column + width[column].toInt().coerceAtLeast(1)
    if (next >= columns || width[next] <= 0) return -1
    val following = text[next]
    if (following.isEmpty()) return -1
    val first = here.codePointAt(0)
    val nextFirst = following.codePointAt(0)
    // Only a cell holding just one code point joins, so a cell libghostty
    // already clustered is never doubled up.
    if (following.length != Character.charCount(nextFirst)) return -1
    if (isSkinTone(nextFirst)) {
      val baseAcceptsModifier = EmojiModifierBases.contains(first) && here.codePoints().noneMatch { isSkinTone(it) }
      return if (baseAcceptsModifier) next else -1
    }
    if (isRegionalIndicator(first) && isRegionalIndicator(nextFirst) && here.length == Character.charCount(first)) {
      return next
    }
    return -1
  }
}
