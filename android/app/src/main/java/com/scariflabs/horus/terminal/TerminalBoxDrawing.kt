package com.scariflabs.horus.terminal

import android.graphics.Canvas
import android.graphics.Paint
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Crisp pixel-snapped Canvas geometry for Unicode Box Drawing (U+2500..U+257F)
 * and Block Elements (U+2580..U+259F).
 *
 * Drawing these directly avoids issuing one HarfBuzz/Skia `drawText` call per
 * border cell in TUI apps (Claude Code, Codex, OpenCode, htop, btop) and
 * eliminates the hairline sub-pixel seams font-rendered borders leave between
 * rows on fractional DPI screens.
 */
internal object TerminalBoxDrawing {
  private const val NONE = 0
  private const val LIGHT = 1
  private const val HEAVY = 2
  private const val DOUBLE = 3

  private fun arms(up: Int, right: Int, down: Int, left: Int): Int =
    (up shl 6) or (right shl 4) or (down shl 2) or left

  /**
   * 128-entry lookup for U+2500..U+257F packed as (up<<6)|(right<<4)|(down<<2)|left.
   * 0 means not handled here (falls back to font glyph).
   */
  private val BOX_ARMS = IntArray(128).apply {
    this[0x00] = arms(NONE, LIGHT, NONE, LIGHT)   // ─
    this[0x01] = arms(NONE, HEAVY, NONE, HEAVY)   // ━
    this[0x02] = arms(LIGHT, NONE, LIGHT, NONE)   // │
    this[0x03] = arms(HEAVY, NONE, HEAVY, NONE)   // ┃
    this[0x0C] = arms(NONE, LIGHT, LIGHT, NONE)   // ┌
    this[0x0D] = arms(NONE, HEAVY, LIGHT, NONE)   // ┍
    this[0x0E] = arms(NONE, LIGHT, HEAVY, NONE)   // ┎
    this[0x0F] = arms(NONE, HEAVY, HEAVY, NONE)   // ┏
    this[0x10] = arms(NONE, NONE, LIGHT, LIGHT)   // ┐
    this[0x11] = arms(NONE, NONE, LIGHT, HEAVY)   // ┑
    this[0x12] = arms(NONE, NONE, HEAVY, LIGHT)   // ┒
    this[0x13] = arms(NONE, NONE, HEAVY, HEAVY)   // ┓
    this[0x14] = arms(LIGHT, LIGHT, NONE, NONE)   // └
    this[0x15] = arms(LIGHT, HEAVY, NONE, NONE)   // ┕
    this[0x16] = arms(HEAVY, LIGHT, NONE, NONE)   // ┖
    this[0x17] = arms(HEAVY, HEAVY, NONE, NONE)   // ┗
    this[0x18] = arms(LIGHT, NONE, NONE, LIGHT)   // ┘
    this[0x19] = arms(LIGHT, NONE, NONE, HEAVY)   // ┙
    this[0x1A] = arms(HEAVY, NONE, NONE, LIGHT)   // ┚
    this[0x1B] = arms(HEAVY, NONE, NONE, HEAVY)   // ┛
    this[0x1C] = arms(LIGHT, LIGHT, LIGHT, NONE)  // ├
    this[0x1D] = arms(LIGHT, HEAVY, LIGHT, NONE)  // ┝
    this[0x1E] = arms(HEAVY, LIGHT, LIGHT, NONE)  // ┞
    this[0x1F] = arms(LIGHT, LIGHT, HEAVY, NONE)  // ┟
    this[0x20] = arms(HEAVY, LIGHT, HEAVY, NONE)  // ┠
    this[0x21] = arms(HEAVY, HEAVY, LIGHT, NONE)  // ┡
    this[0x22] = arms(LIGHT, HEAVY, HEAVY, NONE)  // ┢
    this[0x23] = arms(HEAVY, HEAVY, HEAVY, NONE)  // ┣
    this[0x24] = arms(LIGHT, NONE, LIGHT, LIGHT)  // ┤
    this[0x25] = arms(LIGHT, NONE, LIGHT, HEAVY)  // ┥
    this[0x26] = arms(HEAVY, NONE, LIGHT, LIGHT)  // ┦
    this[0x27] = arms(LIGHT, NONE, HEAVY, LIGHT)  // ┧
    this[0x28] = arms(HEAVY, NONE, HEAVY, LIGHT)  // ┨
    this[0x29] = arms(HEAVY, NONE, LIGHT, HEAVY)  // ┩
    this[0x2A] = arms(LIGHT, NONE, HEAVY, HEAVY)  // ┪
    this[0x2B] = arms(HEAVY, NONE, HEAVY, HEAVY)  // ┫
    this[0x2C] = arms(NONE, LIGHT, LIGHT, LIGHT)  // ┬
    this[0x2D] = arms(NONE, LIGHT, LIGHT, HEAVY)  // ┭
    this[0x2E] = arms(NONE, HEAVY, LIGHT, LIGHT)  // ┮
    this[0x2F] = arms(NONE, HEAVY, LIGHT, HEAVY)  // ┯
    this[0x30] = arms(NONE, LIGHT, HEAVY, LIGHT)  // ┰
    this[0x31] = arms(NONE, LIGHT, HEAVY, HEAVY)  // ┱
    this[0x32] = arms(NONE, HEAVY, HEAVY, LIGHT)  // ┲
    this[0x33] = arms(NONE, HEAVY, HEAVY, HEAVY)  // ┳
    this[0x34] = arms(LIGHT, LIGHT, NONE, LIGHT)  // ┴
    this[0x35] = arms(LIGHT, LIGHT, NONE, HEAVY)  // ┵
    this[0x36] = arms(LIGHT, HEAVY, NONE, LIGHT)  // ┶
    this[0x37] = arms(LIGHT, HEAVY, NONE, HEAVY)  // ┷
    this[0x38] = arms(HEAVY, LIGHT, NONE, LIGHT)  // ┸
    this[0x39] = arms(HEAVY, LIGHT, NONE, HEAVY)  // ┹
    this[0x3A] = arms(HEAVY, HEAVY, NONE, LIGHT)  // ┺
    this[0x3B] = arms(HEAVY, HEAVY, NONE, HEAVY)  // ┻
    this[0x3C] = arms(LIGHT, LIGHT, LIGHT, LIGHT) // ┼
    this[0x3D] = arms(LIGHT, LIGHT, LIGHT, HEAVY) // ┽
    this[0x3E] = arms(LIGHT, HEAVY, LIGHT, LIGHT) // ┾
    this[0x3F] = arms(LIGHT, HEAVY, LIGHT, HEAVY) // ┿
    this[0x40] = arms(HEAVY, LIGHT, LIGHT, LIGHT) // ╀
    this[0x41] = arms(LIGHT, LIGHT, HEAVY, LIGHT) // ╁
    this[0x42] = arms(HEAVY, LIGHT, HEAVY, LIGHT) // ╂
    this[0x43] = arms(HEAVY, LIGHT, LIGHT, HEAVY) // ╃
    this[0x44] = arms(HEAVY, HEAVY, LIGHT, LIGHT) // ╄
    this[0x45] = arms(LIGHT, LIGHT, HEAVY, HEAVY) // ╅
    this[0x46] = arms(LIGHT, HEAVY, HEAVY, LIGHT) // ╆
    this[0x47] = arms(HEAVY, HEAVY, LIGHT, HEAVY) // ╇
    this[0x48] = arms(LIGHT, HEAVY, HEAVY, HEAVY) // ╈
    this[0x49] = arms(HEAVY, LIGHT, HEAVY, HEAVY) // ╉
    this[0x4A] = arms(HEAVY, HEAVY, HEAVY, LIGHT) // ╊
    this[0x4B] = arms(HEAVY, HEAVY, HEAVY, HEAVY) // ╋
    this[0x50] = arms(NONE, DOUBLE, NONE, DOUBLE) // ═
    this[0x51] = arms(DOUBLE, NONE, DOUBLE, NONE) // ║
    this[0x54] = arms(NONE, DOUBLE, DOUBLE, NONE) // ╔
    this[0x57] = arms(NONE, NONE, DOUBLE, DOUBLE) // ╗
    this[0x5A] = arms(DOUBLE, DOUBLE, NONE, NONE) // ╚
    this[0x5D] = arms(DOUBLE, NONE, NONE, DOUBLE) // ╝
    this[0x60] = arms(DOUBLE, DOUBLE, DOUBLE, NONE) // ╠
    this[0x63] = arms(DOUBLE, NONE, DOUBLE, DOUBLE) // ╣
    this[0x66] = arms(NONE, DOUBLE, DOUBLE, DOUBLE) // ╦
    this[0x69] = arms(DOUBLE, DOUBLE, NONE, DOUBLE) // ╩
    this[0x6C] = arms(DOUBLE, DOUBLE, DOUBLE, DOUBLE) // ╬
    this[0x74] = arms(NONE, NONE, NONE, LIGHT)    // ╴
    this[0x75] = arms(LIGHT, NONE, NONE, NONE)    // ╵
    this[0x76] = arms(NONE, LIGHT, NONE, NONE)    // ╶
    this[0x77] = arms(NONE, NONE, LIGHT, NONE)    // ╷
    this[0x78] = arms(NONE, NONE, NONE, HEAVY)    // ╸
    this[0x79] = arms(HEAVY, NONE, NONE, NONE)    // ╹
    this[0x7A] = arms(NONE, HEAVY, NONE, NONE)    // ╺
    this[0x7B] = arms(NONE, NONE, HEAVY, NONE)    // ╻
    this[0x7C] = arms(NONE, HEAVY, NONE, LIGHT)   // ╼
    this[0x7D] = arms(LIGHT, NONE, HEAVY, NONE)   // ╽
    this[0x7E] = arms(NONE, LIGHT, NONE, HEAVY)   // ╾
    this[0x7F] = arms(HEAVY, NONE, LIGHT, NONE)   // ╿
  }

  /** Quadrant masks for U+2596..U+259F: bit 0=UL, 1=UR, 2=LL, 3=LR. */
  private val QUADRANTS = intArrayOf(
    0b0100, // ▖ LL
    0b1000, // ▗ LR
    0b0001, // ▘ UL
    0b1101, // ▙ UL+LL+LR
    0b1001, // ▚ UL+LR
    0b0111, // ▛ UL+UR+LL
    0b1011, // ▜ UL+UR+LR
    0b0010, // ▝ UR
    0b0110, // ▞ UR+LL
    0b1110, // ▟ UR+LL+LR
  )

  fun canDraw(ch: Char): Boolean {
    val code = ch.code
    if (code in 0x2580..0x259F) return true
    if (code in 0x256D..0x2570) return true
    return code in 0x2500..0x257F && BOX_ARMS[code - 0x2500] != 0
  }

  /**
   * Draws [ch] into the cell rectangle ([x], [y], [x]+[cellWidth], [y]+[cellHeight]).
   * Returns true if drawn, false to fall back to font rendering.
   */
  fun draw(
    canvas: Canvas,
    paint: Paint,
    ch: Char,
    x: Float,
    y: Float,
    cellWidth: Float,
    cellHeight: Float,
    color: Int,
    density: Float,
  ): Boolean {
    val code = ch.code
    if (code < 0x2500 || code > 0x259F) return false

    val left = floor(x)
    val top = floor(y)
    val right = ceil(x + cellWidth)
    val bottom = ceil(y + cellHeight)

    if (code >= 0x2580) {
      drawBlock(canvas, paint, code, left, top, right, bottom, color)
      return true
    }

    val light = max(1f, (density * 0.9f).roundToInt().toFloat())
    if (code in 0x256D..0x2570) {
      drawRoundedCorner(canvas, paint, code, left, top, right, bottom, light, color)
      return true
    }

    val spec = BOX_ARMS[code - 0x2500]
    if (spec == 0) return false
    drawBoxArms(canvas, paint, spec, left, top, right, bottom, light, color)
    return true
  }

  private fun drawBlock(
    canvas: Canvas,
    paint: Paint,
    code: Int,
    left: Float,
    top: Float,
    right: Float,
    bottom: Float,
    color: Int,
  ) {
    val w = right - left
    val h = bottom - top
    paint.style = Paint.Style.FILL
    paint.color = color
    when (code) {
      0x2580 -> canvas.drawRect(left, top, right, top + h * 0.5f, paint) // ▀
      in 0x2581..0x2588 -> {
        val eighths = code - 0x2580
        canvas.drawRect(left, bottom - h * (eighths / 8f), right, bottom, paint)
      }
      in 0x2589..0x258F -> {
        val eighths = 8 - (code - 0x2588)
        canvas.drawRect(left, top, left + w * (eighths / 8f), bottom, paint)
      }
      0x2590 -> canvas.drawRect(left + w * 0.5f, top, right, bottom, paint) // ▐
      0x2591 -> {
        paint.color = scaleAlpha(color, 0x40)
        canvas.drawRect(left, top, right, bottom, paint)
      }
      0x2592 -> {
        paint.color = scaleAlpha(color, 0x80)
        canvas.drawRect(left, top, right, bottom, paint)
      }
      0x2593 -> {
        paint.color = scaleAlpha(color, 0xBF)
        canvas.drawRect(left, top, right, bottom, paint)
      }
      0x2594 -> canvas.drawRect(left, top, right, top + h * 0.125f, paint) // ▔
      0x2595 -> canvas.drawRect(right - w * 0.125f, top, right, bottom, paint) // ▕
      in 0x2596..0x259F -> {
        val mask = QUADRANTS[code - 0x2596]
        val midX = left + w * 0.5f
        val midY = top + h * 0.5f
        if (mask and 0b0001 != 0) canvas.drawRect(left, top, midX, midY, paint)
        if (mask and 0b0010 != 0) canvas.drawRect(midX, top, right, midY, paint)
        if (mask and 0b0100 != 0) canvas.drawRect(left, midY, midX, bottom, paint)
        if (mask and 0b1000 != 0) canvas.drawRect(midX, midY, right, bottom, paint)
      }
    }
  }

  private fun drawRoundedCorner(
    canvas: Canvas,
    paint: Paint,
    code: Int,
    left: Float,
    top: Float,
    right: Float,
    bottom: Float,
    light: Float,
    color: Int,
  ) {
    val cx = (left + right) * 0.5f
    val cy = (top + bottom) * 0.5f
    val r = min(cx - left, cy - top)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = light
    paint.strokeCap = Paint.Cap.BUTT
    paint.color = color
    when (code) {
      0x256D -> { // ╭ down + right
        canvas.drawArc(cx, cy, cx + 2f * r, cy + 2f * r, 180f, 90f, false, paint)
        if (cy + r < bottom) canvas.drawLine(cx, cy + r, cx, bottom, paint)
        if (cx + r < right) canvas.drawLine(cx + r, cy, right, cy, paint)
      }
      0x256E -> { // ╮ down + left
        canvas.drawArc(cx - 2f * r, cy, cx, cy + 2f * r, 270f, 90f, false, paint)
        if (cy + r < bottom) canvas.drawLine(cx, cy + r, cx, bottom, paint)
        if (cx - r > left) canvas.drawLine(left, cy, cx - r, cy, paint)
      }
      0x256F -> { // ╯ up + left
        canvas.drawArc(cx - 2f * r, cy - 2f * r, cx, cy, 0f, 90f, false, paint)
        if (cy - r > top) canvas.drawLine(cx, top, cx, cy - r, paint)
        if (cx - r > left) canvas.drawLine(left, cy, cx - r, cy, paint)
      }
      0x2570 -> { // ╰ up + right
        canvas.drawArc(cx, cy - 2f * r, cx + 2f * r, cy, 90f, 90f, false, paint)
        if (cy - r > top) canvas.drawLine(cx, top, cx, cy - r, paint)
        if (cx + r < right) canvas.drawLine(cx + r, cy, right, cy, paint)
      }
    }
    paint.style = Paint.Style.FILL
  }

  private fun drawBoxArms(
    canvas: Canvas,
    paint: Paint,
    spec: Int,
    left: Float,
    top: Float,
    right: Float,
    bottom: Float,
    light: Float,
    color: Int,
  ) {
    val up = (spec shr 6) and 3
    val rightArm = (spec shr 4) and 3
    val down = (spec shr 2) and 3
    val leftArm = spec and 3

    val cx = (left + right) * 0.5f
    val cy = (top + bottom) * 0.5f
    val heavy = light * 2f
    val gap = max(light, (light * 1.25f).roundToInt().toFloat())

    paint.style = Paint.Style.FILL
    paint.color = color

    // Pure double-line glyphs: draw cleanly joined parallel rails.
    if (up == DOUBLE || rightArm == DOUBLE || down == DOUBLE || leftArm == DOUBLE) {
      val halfW = light * 0.5f
      val offset = gap
      val x1 = cx - offset
      val x2 = cx + offset
      val y1 = cy - offset
      val y2 = cy + offset
      if (up == DOUBLE) {
        val end1 = if (leftArm == DOUBLE) y1 + halfW else if (rightArm == DOUBLE) y2 + halfW else cy + halfW
        val end2 = if (rightArm == DOUBLE) y1 + halfW else if (leftArm == DOUBLE) y2 + halfW else cy + halfW
        canvas.drawRect(x1 - halfW, top, x1 + halfW, end1, paint)
        canvas.drawRect(x2 - halfW, top, x2 + halfW, end2, paint)
      }
      if (down == DOUBLE) {
        val start1 = if (leftArm == DOUBLE) y2 - halfW else if (rightArm == DOUBLE) y1 - halfW else cy - halfW
        val start2 = if (rightArm == DOUBLE) y2 - halfW else if (leftArm == DOUBLE) y1 - halfW else cy - halfW
        canvas.drawRect(x1 - halfW, start1, x1 + halfW, bottom, paint)
        canvas.drawRect(x2 - halfW, start2, x2 + halfW, bottom, paint)
      }
      if (leftArm == DOUBLE) {
        val end1 = if (up == DOUBLE) x1 + halfW else if (down == DOUBLE) x2 + halfW else cx + halfW
        val end2 = if (down == DOUBLE) x1 + halfW else if (up == DOUBLE) x2 + halfW else cx + halfW
        canvas.drawRect(left, y1 - halfW, end1, y1 + halfW, paint)
        canvas.drawRect(left, y2 - halfW, end2, y2 + halfW, paint)
      }
      if (rightArm == DOUBLE) {
        val start1 = if (up == DOUBLE) x2 - halfW else if (down == DOUBLE) x1 - halfW else cx - halfW
        val start2 = if (down == DOUBLE) x2 - halfW else if (up == DOUBLE) x1 - halfW else cx - halfW
        canvas.drawRect(start1, y1 - halfW, right, y1 + halfW, paint)
        canvas.drawRect(start2, y2 - halfW, right, y2 + halfW, paint)
      }
      return
    }

    // Light & heavy arms: join at center using the thickest orthogonal half-width.
    val hHalf = when {
      leftArm == HEAVY || rightArm == HEAVY -> heavy * 0.5f
      leftArm == LIGHT || rightArm == LIGHT -> light * 0.5f
      else -> 0f
    }
    val vHalf = when {
      up == HEAVY || down == HEAVY -> heavy * 0.5f
      up == LIGHT || down == LIGHT -> light * 0.5f
      else -> 0f
    }

    if (up != NONE) {
      val hw = if (up == HEAVY) heavy * 0.5f else light * 0.5f
      canvas.drawRect(cx - hw, top, cx + hw, cy + max(hw, hHalf), paint)
    }
    if (down != NONE) {
      val hw = if (down == HEAVY) heavy * 0.5f else light * 0.5f
      canvas.drawRect(cx - hw, cy - max(hw, hHalf), cx + hw, bottom, paint)
    }
    if (leftArm != NONE) {
      val hh = if (leftArm == HEAVY) heavy * 0.5f else light * 0.5f
      canvas.drawRect(left, cy - hh, cx + max(hh, vHalf), cy + hh, paint)
    }
    if (rightArm != NONE) {
      val hh = if (rightArm == HEAVY) heavy * 0.5f else light * 0.5f
      canvas.drawRect(cx - max(hh, vHalf), cy - hh, right, cy + hh, paint)
    }
  }

  private fun scaleAlpha(color: Int, factor: Int): Int {
    val alpha = ((color ushr 24) * factor) / 255
    return (color and 0x00FFFFFF) or ((alpha and 0xFF) shl 24)
  }
}
