package com.scariflabs.horus.terminal

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.Typeface
import android.os.Build
import android.os.SystemClock
import android.view.ActionMode
import android.view.HapticFeedbackConstants
import android.view.InputDevice
import android.view.Menu
import android.view.MenuItem
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.widget.EdgeEffect
import android.widget.Magnifier
import android.widget.OverScroller
import android.widget.Toast
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import com.facebook.react.uimanager.events.NativeGestureUtil
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private class TerminalCanvasEvent(
  surfaceId: Int,
  viewTag: Int,
  private val name: String,
  private val coalesce: Boolean,
  private val data: WritableMap,
) : Event<TerminalCanvasEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = name

  override fun canCoalesce(): Boolean = coalesce

  override fun getEventData(): WritableMap = data
}

/**
 * The terminal surface. With a native session it draws libghostty frames and
 * handles touch itself, like a desktop terminal: drag and fling scroll the
 * scrollback with pixel precision, the view stays put while output arrives
 * above it, and it follows the output again once scrolled to the bottom. On
 * a full-screen app a drag becomes mouse-wheel or arrow-key input. A long
 * press selects text, with handles and the system Copy toolbar. A tap opens
 * a link or clicks for apps that track the mouse; it never opens the keyboard.
 *
 * Without a native session it draws a JS snapshot frame inside a ScrollView.
 */
class TerminalCanvasView(context: Context) : View(context) {
  private data class Cell(
    val text: String,
    val column: Int,
    val width: Int,
    val foreground: Int,
    val background: Int,
    val bold: Boolean,
    val italic: Boolean,
    val dim: Boolean,
    val underline: Boolean,
    val strikethrough: Boolean,
    val invisible: Boolean,
  )

  private data class Line(
    val cells: List<Cell>,
  )

  private data class Frame(
    val lines: List<Line>,
    val cursorRow: Int,
    val cursorColumn: Int,
    val cursorVisible: Boolean,
  )

  private data class LinkRange(
    val row: Int,
    val startColumn: Int,
    val endColumn: Int,
  )

  private data class TextStyle(
    val foreground: Int,
    val bold: Boolean,
    val italic: Boolean,
    val dim: Boolean,
    val underline: Boolean,
    val strikethrough: Boolean,
  )

  private data class ViewportRequest(val follow: Boolean, val topRow: Int, val above: Int, val below: Int)

  private enum class TouchMode { NONE, PENDING, SCROLL, WHEEL, SELECT, HANDLE, ZOOM, JUMP_PILL, IGNORED }

  private val typefaces = cachedTypefaces(context)
  private val normalTypeface = typefaces.normal
  private val boldTypeface = typefaces.bold
  private val italicTypeface = typefaces.italic
  private val boldItalicTypeface = typefaces.boldItalic
  private val runText = StringBuilder()
  private val wrappedLinkCache = NativeTerminalLinks.WrappedLinkCache()
  private val visibleRect = Rect()
  private val fontMetrics = Paint.FontMetrics()
  private val underlinePath = Path()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
    isLinearText = true
  }
  private val backgroundColor = Color.parseColor("#090C0D")
  private val linkForeground = Color.parseColor("#E4AE5F")
  private val parsedColorCache = HashMap<String, Int>()
  private var frame: Frame? = null
  private var linksByRow: Map<Int, List<LinkRange>> = emptyMap()
  private var cellWidthDp = 8f
  private var cellHeightDp = 19f
  private var fontSizeDp = 13f
  private var running = false
  private var nativeSessionId: String? = null
  private var nativeRows = 24
  private var nativeColumns = 80
  private var nativeEngine: NativeTerminalEngine? = null
  private var nativeSubscription: AutoCloseable? = null
  private var nativeLoadingText: String? = null
  private var lastMetaAlternate: Boolean? = null
  private var lastMetaHasContent: Boolean? = null
  private var lastMetaMouseTracking: Boolean? = null
  private var lastMetaMouseSgr: Boolean? = null
  private var lastSearchJumpSerial = 0
  private var lastSearchActive = false
  private var lastSearchTotal = -1
  private var lastSearchIndex = -2
  private var nativeCursorHiddenAt = 0L
  private var nativeCursorLastRow = -1
  private var nativeCursorLastColumn = -1
  private var cursorBlinkAnchorAt = 0L
  private var lastBellCount = -1
  private var lastBellHapticAt = 0L
  private var lastTitle: String? = null
  private var cachedBaselineFontSize = -1f
  private var cachedBaselineRowHeight = -1f
  private var cachedBaselineOffset = 0f

  // Pinch-to-zoom state.
  private var zoomActive = false
  private var followingAtTouchDown = true
  private var wasFollowingBeforeZoom = true
  private var zoomPillHiddenAt = 0L
  private val zoomPillFade = Runnable { invalidate() }
  private val scaleDetector = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
    override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
      if (nativeEngine == null || selectionActive) return false
      wasFollowingBeforeZoom = following || followingAtTouchDown
      zoomActive = true
      touchMode = TouchMode.ZOOM
      removeCallbacks(longPress)
      scroller.forceFinished(true)
      flingDirection = 0
      lastEvent?.let(::claimGesture)
      invalidate()
      return true
    }

    override fun onScale(detector: ScaleGestureDetector): Boolean {
      if (!zoomActive) return false
      val factor = detector.scaleFactor
      if (!factor.isFinite() || factor <= 0f) return false
      val nextSize = (fontSizeDp * factor).coerceIn(MIN_FONT_SIZE_DP, MAX_FONT_SIZE_DP)
      if (abs(nextSize - fontSizeDp) < 0.05f) return true
      applyScaledFontMetrics(nextSize)
      invalidate()
      return true
    }

    override fun onScaleEnd(detector: ScaleGestureDetector) {
      if (!zoomActive) return
      zoomActive = false
      // Snap to clean 0.5dp increments on release so column math stays crisp.
      val snapped = ((fontSizeDp * 2f).roundToInt() / 2f).coerceIn(MIN_FONT_SIZE_DP, MAX_FONT_SIZE_DP)
      applyScaledFontMetrics(snapped)
      if (wasFollowingBeforeZoom) {
        following = true
        lastTailAnchor = 0
      }
      zoomPillHiddenAt = SystemClock.uptimeMillis() + ZOOM_PILL_HOLD_MS
      removeCallbacks(zoomPillFade)
      postDelayed(zoomPillFade, ZOOM_PILL_HOLD_MS)
      emit(EVENT_FONT_SCALE, false, Arguments.createMap().apply {
        putDouble("fontSize", fontSizeDp.toDouble())
        putDouble("cellWidth", cellWidthDp.toDouble())
        putDouble("cellHeight", cellHeightDp.toDouble())
      })
      invalidate()
    }
  })

  private val topEdgeEffect = EdgeEffect(context)
  private val bottomEdgeEffect = EdgeEffect(context)
  private var magnifier: Magnifier? = null
  private var jumpPillVisible = false
  private var jumpPillCenterX = 0f
  private var jumpPillCenterY = 0f
  private var jumpPillRadius = 0f

  // Scroll position. While [following], the view shows the end of the
  // output; otherwise [scrollTop] is the screen row (0 = top of the
  // scrollback, fractional for smooth scrolling) at the top edge.
  private var following = true
  private var scrollTop = 0.0
  // Alternate screens have no scrollback; when taller than the view (the
  // keyboard is open), this many rows are scrolled off to keep the cursor visible.
  private var alternateOffset = 0.0
  private var lastTailAnchor = 0
  private var lastFrame: NativeTerminalEngine.Frame? = null
  private var lastRequest: ViewportRequest? = null
  private var lastInputCount = 0L
  private val scroller = OverScroller(context)
  private var flingIsWheel = false
  private var flingDirection = 0
  private var flingLastY = 0
  private var velocityTracker: VelocityTracker? = null
  private val viewConfiguration = ViewConfiguration.get(context)
  private val touchSlop = viewConfiguration.scaledTouchSlop
  private val minFlingVelocity = viewConfiguration.scaledMinimumFlingVelocity
  private val maxFlingVelocity = viewConfiguration.scaledMaximumFlingVelocity
  private var touchMode = TouchMode.NONE
  private var touchActive = false
  /** The latest touch event, kept to hand React Native when a long press claims the gesture. */
  private var lastEvent: MotionEvent? = null
  private var gestureClaimed = false
  private var downX = 0f
  private var downY = 0f
  private var lastTouchX = 0f
  private var lastTouchY = 0f
  private var wheelRemainder = 0f
  private var scrollbarShownAt = 0L

  // Selection. The terminal owns the selected range; the view keeps the
  // long-pressed word to extend from, or the fixed end while a handle moves.
  private var anchorStart: IntArray? = null
  private var anchorEnd: IntArray? = null
  private var handleFixed: IntArray? = null
  /** The finger moved after the long press, so the selection follows it. */
  private var selectionDragged = false
  private var lastDragColumn = -1
  private var lastDragRow = -1
  /** From the finger to the centre of the cell the grabbed handle marks. */
  private var handleOffsetX = 0f
  private var handleOffsetY = 0f
  /** Bounds returned by selectWord before the next frame with header bounds lands. */
  private var pendingSelectionBounds: IntArray? = null
  private var selectionActive = false
  /** The frame shown when the selection began; it predates the selection, so it has none. */
  private var selectionStartFrame: NativeTerminalEngine.Frame? = null
  private var selectionClearRequest = 0
  private var actionMode: ActionMode? = null
  private var restartingActionMode = false
  private var autoScrollRowsPerSec = 0.0
  private var autoScrollLastNanos = 0L
  private val longPress = Runnable { onLongPress() }
  private val scrollbarFade = Runnable { invalidate() }
  private val cursorBlink = Runnable { invalidate() }
  private val autoScroll = object : Runnable {
    override fun run() {
      if (autoScrollRowsPerSec == 0.0 || (touchMode != TouchMode.SELECT && touchMode != TouchMode.HANDLE)) {
        autoScrollLastNanos = 0L
        return
      }
      val now = System.nanoTime()
      val dt = if (autoScrollLastNanos == 0L) 1.0 / 60.0 else ((now - autoScrollLastNanos) / 1_000_000_000.0).coerceIn(0.0, 0.05)
      autoScrollLastNanos = now
      scrollByRows(autoScrollRowsPerSec * dt)
      dragSelectionTo(lastTouchX, lastTouchY)
      postOnAnimation(this)
    }
  }

  init {
    setWillNotDraw(false)
    setBackgroundColor(backgroundColor)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    isHapticFeedbackEnabled = true
  }

  fun setFrame(value: ReadableMap?) {
    frame = value?.let(::readFrame)
    invalidate()
  }

  fun setNativeSessionId(value: String?) {
    if (nativeSessionId == value && (value == null || nativeEngine != null)) return
    nativeSessionId = value?.takeIf(String::isNotEmpty)
    lastMetaAlternate = null
    lastMetaHasContent = null
    lastMetaMouseTracking = null
    lastMetaMouseSgr = null
    lastSearchJumpSerial = 0
    lastSearchActive = false
    lastSearchTotal = -1
    lastSearchIndex = -2
    nativeCursorHiddenAt = 0L
    nativeCursorLastRow = -1
    nativeCursorLastColumn = -1
    cursorBlinkAnchorAt = 0L
    lastBellCount = -1
    lastBellHapticAt = 0L
    lastTitle = null
    following = true
    scrollTop = 0.0
    alternateOffset = 0.0
    lastFrame = null
    lastRequest = null
    wrappedLinkCache.clear()
    flingDirection = 0
    scroller.forceFinished(true)
    topEdgeEffect.finish()
    bottomEdgeEffect.finish()
    removeCallbacks(scrollbarFade)
    removeCallbacks(cursorBlink)
    removeCallbacks(zoomPillFade)
    endSelectionUi()
    bindNativeEngine()
  }

  fun setNativeRows(value: Int) {
    val coerced = value.coerceIn(2, 250)
    if (nativeRows == coerced) return
    nativeRows = coerced
    if (nativeSessionId != null && nativeEngine == null) bindNativeEngine() else invalidate()
  }

  fun setNativeColumns(value: Int) {
    val coerced = value.coerceIn(2, 500)
    if (nativeColumns == coerced) return
    nativeColumns = coerced
    if (nativeSessionId != null && nativeEngine == null) bindNativeEngine() else invalidate()
  }

  fun setNativeLoadingText(value: String?) {
    nativeLoadingText = value?.takeIf(String::isNotEmpty)
    invalidate()
  }

  fun setLinks(value: ReadableArray?) {
    if (value == null) {
      linksByRow = emptyMap()
      invalidate()
      return
    }
    val grouped = HashMap<Int, MutableList<LinkRange>>()
    for (index in 0 until value.size()) {
      val item = value.getMap(index) ?: continue
      val row = item.getIntOrNull("row") ?: continue
      val startColumn = item.getIntOrNull("startColumn") ?: continue
      val endColumn = item.getIntOrNull("endColumn") ?: continue
      if (row < 0 || startColumn < 0 || endColumn <= startColumn) continue
      grouped.getOrPut(row) { ArrayList() }.add(LinkRange(row, startColumn, endColumn))
    }
    linksByRow = grouped
    invalidate()
  }

  fun setCellWidth(value: Float) {
    if (!zoomActive && value.isFinite() && value > 0f) {
      cellWidthDp = value
      invalidate()
    }
  }

  fun setCellHeight(value: Float) {
    if (!zoomActive && value.isFinite() && value > 0f) {
      cellHeightDp = value
      invalidate()
    }
  }

  fun setFontSize(value: Float) {
    if (!zoomActive && value.isFinite() && value > 0f) {
      fontSizeDp = value
      invalidate()
    }
  }

  fun setRunning(value: Boolean) {
    running = value
    invalidate()
  }

  /** Sets or clears the scrollback search needle (runs off the UI thread). */
  fun setSearchQuery(query: String?) {
    nativeEngine?.setSearchQuery(query)
  }

  /** Steps to the next older ([older]=true) or newer search match. */
  fun stepSearch(older: Boolean) {
    nativeEngine?.stepSearch(older)
  }

  /** React Native asks to drop the selection (Back) by bumping this counter. */
  fun setSelectionClearRequest(value: Int) {
    if (value == selectionClearRequest) return
    selectionClearRequest = value
    clearSelection()
  }

  private fun clearSelection() {
    nativeEngine?.clearSelection()
    endSelectionUi()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (nativeSessionId != null) bindNativeEngine()
    sendFocusReport(hasWindowFocus())
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    sendFocusReport(hasWindowFocus)
  }

  private fun sendFocusReport(focused: Boolean) {
    val id = nativeSessionId ?: return
    val bytes = nativeEngine?.encodeFocus(focused) ?: return
    if (bytes.isNotEmpty()) NativeTerminalEngineRegistry.writeInput(id, bytes, userInput = false)
  }

  override fun onDetachedFromWindow() {
    nativeSubscription?.close()
    nativeSubscription = null
    nativeEngine = null
    lastFrame = null
    wrappedLinkCache.clear()
    parsedColorCache.clear()
    velocityTracker?.recycle()
    velocityTracker = null
    removeCallbacks(longPress)
    removeCallbacks(scrollbarFade)
    removeCallbacks(cursorBlink)
    removeCallbacks(zoomPillFade)
    removeCallbacks(autoScroll)
    dismissMagnifier()
    magnifier = null
    topEdgeEffect.finish()
    bottomEdgeEffect.finish()
    actionMode?.finish()
    actionMode = null
    lastEvent?.recycle()
    lastEvent = null
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    topEdgeEffect.setSize(w, h)
    bottomEdgeEffect.setSize(w, h)
    invalidate()
  }

  private fun applyScaledFontMetrics(nextFontSizeDp: Float) {
    fontSizeDp = nextFontSizeDp
    paint.typeface = normalTypeface
    paint.textSize = nextFontSizeDp * density
    val sampleWidthPx = paint.measureText(FONT_MEASURE_SAMPLE)
    if (sampleWidthPx.isFinite() && sampleWidthPx > 0f) {
      cellWidthDp = sampleWidthPx / FONT_MEASURE_SAMPLE.length / density
    }
    cellHeightDp = max(12f, (nextFontSizeDp * 1.5f).roundToInt().toFloat())
  }

  private val density: Float get() = resources.displayMetrics.density
  private val cellWidthPx: Float get() = cellWidthDp * density
  private val cellHeightPx: Float get() = cellHeightDp * density
  private val visibleRows: Double get() = if (cellHeightPx > 0f) height / cellHeightPx.toDouble() else 0.0

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val cellWidth = cellWidthPx
    val cellHeight = cellHeightPx
    if (!cellWidth.isFinite() || !cellHeight.isFinite() || cellWidth <= 0f || cellHeight <= 0f) {
      canvas.drawColor(backgroundColor)
      return
    }

    paint.textSize = fontSizeDp * density
    val engine = nativeEngine
    if (engine != null) {
      val current = engine.displayFrame()
      canvas.drawColor(current.defaultBackgroundColor)
      notifyNativeFrameMeta(current)
      val loadingText = nativeLoadingText
      // During first-run provisioning the native parser is already receiving
      // the installer transcript in the normal screen. Show that bounded
      // transcript as soon as it has content; keep the spinner only while the
      // PTY is still blank or the alternate TUI has not painted yet.
      if (loadingText != null && !current.hasVisibleContent) {
        drawLoading(canvas, loadingText, density)
        postInvalidateOnAnimation()
        return
      }
      drawNativeFrame(canvas, engine, current, cellWidth, cellHeight)
      return
    }
    canvas.drawColor(backgroundColor)
    val loadingText = nativeLoadingText
    if (nativeSessionId != null && loadingText != null) {
      drawLoading(canvas, loadingText, density)
      postInvalidateOnAnimation()
      return
    }
    val currentFrame = frame ?: return
    val baselineOffset = baselineOffset(cellHeight)
    updateVisibleRect()
    val firstRow = max(0, floor(visibleRect.top / cellHeight).toInt())
    val lastRow = min(currentFrame.lines.size, ceil(visibleRect.bottom / cellHeight).toInt())
    for (rowIndex in firstRow until lastRow) {
      val line = currentFrame.lines[rowIndex]
      val rowTop = rowIndex * cellHeight
      drawLine(canvas, line, rowIndex, cellWidth, cellHeight, rowTop, rowTop + baselineOffset)
    }

    if (running && currentFrame.cursorVisible && currentFrame.cursorRow in currentFrame.lines.indices) {
      paint.style = Paint.Style.FILL
      paint.color = CURSOR_COLOR
      val left = currentFrame.cursorColumn.coerceAtLeast(0) * cellWidth
      val top = currentFrame.cursorRow * cellHeight
      canvas.drawRect(left, top, left + cellWidth, top + cellHeight, paint)
    }
  }

  // ---------------------------------------------------------------------------
  // Native frame layout and drawing
  // ---------------------------------------------------------------------------

  /** Screen row at the top edge while following the output. */
  private fun tailTop(frame: NativeTerminalEngine.Frame): Double {
    val activeTop = frame.activeTop
    val visible = visibleRows
    if (frame.alternate) {
      val cursor = if (frame.cursorRow >= 0) frame.screenRow(frame.cursorRow) - activeTop else -1
      alternateOffset = TerminalViewport.alternateOffset(alternateOffset, frame.rows, visible, cursor)
      return activeTop + alternateOffset
    }
    // Scrolled back, the frame may not hold the whole active screen: keep the last anchor.
    val activeCaptured = frame.frameRow(activeTop) >= 0 && frame.frameRow(activeTop + frame.rows - 1) < frame.lines.size
    var anchor = lastTailAnchor
    if (activeCaptured) {
      anchor = -1
      if (frame.lastContentRow >= 0) anchor = frame.screenRow(frame.lastContentRow) - activeTop
      if (frame.cursorRow >= 0) anchor = max(anchor, frame.screenRow(frame.cursorRow) - activeTop)
      lastTailAnchor = anchor.coerceAtLeast(0)
    }
    return activeTop + TerminalViewport.tailOffset(frame.rows, visible, anchor)
  }

  /** Screen row at the top edge of the view for [frame]. */
  private fun viewTop(frame: NativeTerminalEngine.Frame): Double {
    val tail = tailTop(frame)
    if (following || frame.alternate) return tail
    if (scrollTop >= tail) {
      following = true
      return tail
    }
    scrollTop = scrollTop.coerceAtLeast(0.0)
    return scrollTop
  }

  /**
   * Keeps the scroll position on the same text when the scrollback lost rows
   * at the top (the history limit) or rows were renumbered, using row identity.
   */
  private fun reanchor(previous: NativeTerminalEngine.Frame?, next: NativeTerminalEngine.Frame) {
    if (following || previous == null || previous === next) return
    val previousIds = previous.rowIds ?: return
    val nextIds = next.rowIds ?: return
    val previousIndex = previous.frameRow(floor(scrollTop).toInt())
    if (previousIndex !in previous.lines.indices) return
    val id0 = previousIds[previousIndex * 2]
    val id1 = previousIds[previousIndex * 2 + 1]
    if (id0 == 0L && id1 == 0L) return
    for (index in next.lines.indices) {
      if (nextIds[index * 2] == id0 && nextIds[index * 2 + 1] == id1) {
        val delta = next.screenRow(index) - previous.screenRow(previousIndex)
        if (delta != 0) scrollTop += delta
        return
      }
    }
  }

  /** Asks the engine to capture the rows around [top] that the view needs next. */
  private fun ensureViewport(engine: NativeTerminalEngine, frame: NativeTerminalEngine.Frame, top: Double) {
    val rows = frame.rows.coerceAtLeast(2)
    val request = if (following || frame.alternate) {
      // At rest only the screen is needed. A finger on the glass may start a
      // scroll, so capture a screen of scrollback above to scroll into at once.
      ViewportRequest(true, 0, if (touchActive || !scroller.isFinished) rows else FOLLOW_IDLE_ABOVE, 0)
    } else {
      val captureStart = frame.screenRow(0)
      val captureEnd = frame.screenRow(frame.lines.size)
      val flinging = !scroller.isFinished && !flingIsWheel
      val margin = if (flinging) max(8, rows / 2) else max(4, rows / 3)
      val visible = visibleRows
      val short = (top < captureStart + margin && captureStart > 0) ||
        (top + visible > captureEnd - margin && captureEnd < frame.totalRows) ||
        frame.followingActive && top + visible < frame.activeTop
      val previous = lastRequest
      if (!short && previous != null && !previous.follow) return
      // Pre-buffer two screens ahead in the fling direction so fast flings through
      // deep scrollback never outrun the async native sync.
      val above = if (flinging && flingDirection < 0) rows * 2 else if (flinging) max(rows / 2, 4) else rows
      val below = if (flinging && flingDirection > 0) rows * 2 else if (flinging) max(rows / 2, 4) else rows
      ViewportRequest(false, floor(top).toInt().coerceAtLeast(0), above, below)
    }
    if (request == lastRequest) return
    lastRequest = request
    engine.setViewport(request.follow, request.topRow, request.above, request.below)
  }

  private fun drawNativeFrame(
    canvas: Canvas,
    engine: NativeTerminalEngine,
    frame: NativeTerminalEngine.Frame,
    cellWidth: Float,
    cellHeight: Float,
  ) {
    reanchor(lastFrame, frame)
    lastFrame = frame
    if (engine.inputCount != lastInputCount) {
      // Typing jumps back to the output and ends a selection, like a desktop terminal.
      lastInputCount = engine.inputCount
      cursorBlinkAnchorAt = SystemClock.uptimeMillis()
      if (!following) {
        following = true
        flingDirection = 0
        scroller.forceFinished(true)
      }
      if (selectionActive) clearSelection()
    }
    val pageDelta = engine.consumeHalfPageScroll()
    if (pageDelta != 0 && !frame.alternate) {
      val step = max(1.0, visibleRows * 0.5)
      val tail = tailTop(frame)
      val base = viewTop(frame)
      val next = (base + pageDelta * step).coerceIn(0.0, max(0.0, tail))
      following = next >= tail - FOLLOW_EPSILON_ROWS
      scrollTop = next
      scrollbarShownAt = SystemClock.uptimeMillis()
    }
    if (lastBellCount < 0) {
      lastBellCount = frame.bellCount
    } else if (frame.bellCount != lastBellCount) {
      lastBellCount = frame.bellCount
      val now = SystemClock.uptimeMillis()
      if (now - lastBellHapticAt >= BELL_HAPTIC_COOLDOWN_MS) {
        lastBellHapticAt = now
        performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
      }
    }
    if (frame.title != lastTitle) {
      lastTitle = frame.title
      emit(EVENT_TITLE, true, Arguments.createMap().apply { putString("title", frame.title) })
    }
    if (frame.selectionBounds != null) pendingSelectionBounds = null
    if (frame.searchJumpSerial != lastSearchJumpSerial) {
      lastSearchJumpSerial = frame.searchJumpSerial
      if (frame.searchActive && frame.searchTargetRow >= 0 && !frame.alternate) {
        val tail = tailTop(frame)
        val desired = (frame.searchTargetRow - visibleRows * 0.4).coerceIn(0.0, max(0.0, tail))
        following = desired >= tail - FOLLOW_EPSILON_ROWS
        scrollTop = desired
        flingDirection = 0
        scroller.forceFinished(true)
      }
    }
    notifySearchState(frame)
    if (selectionActive && frame.selection == null && frame !== selectionStartFrame &&
      touchMode != TouchMode.SELECT && touchMode != TouchMode.HANDLE
    ) {
      // The app cleared the screen under the selection.
      endSelectionUi()
    }

    val top = viewTop(frame)
    ensureViewport(engine, frame, top)
    val background = frame.defaultBackgroundColor
    val baselineOffset = baselineOffset(cellHeight)
    val viewHeight = height.toFloat()
    for (index in frame.lines.indices) {
      val y = ((frame.screenRow(index) - top) * cellHeight).toFloat()
      if (y + cellHeight <= 0f || y >= viewHeight) continue
      val links = NativeTerminalLinks.rowLinks(frame.lines, index, wrappedLinkCache)
      drawNativeLine(canvas, frame.lines[index], links, frame.columns, background, cellWidth, cellHeight, y, y + baselineOffset)
    }
    frame.searchMatches?.let { drawSearchMatches(canvas, frame, it, top, cellWidth, cellHeight) }
    frame.selection?.let { drawSelection(canvas, frame, it, top, cellWidth, cellHeight) }
    if (running && updateNativeCursor(frame) && nativeCursorLastRow in frame.lines.indices) {
      if (shouldShowCursorBlink(frame)) {
        val cursorY = ((frame.screenRow(nativeCursorLastRow) - top) * cellHeight).toFloat()
        drawCursor(canvas, frame, cursorY, cursorY + baselineOffset, cellWidth, cellHeight)
      }
    } else {
      removeCallbacks(cursorBlink)
    }
    if (selectionActive) drawHandles(canvas, frame, top, cellWidth, cellHeight)
    drawScrollbar(canvas, frame, top)
    drawJumpToBottomPill(canvas, frame, top)
    drawProgressBar(canvas, frame)
    drawEdgeEffects(canvas)
    drawZoomPill(canvas)
  }

  private fun shouldShowCursorBlink(frame: NativeTerminalEngine.Frame): Boolean {
    removeCallbacks(cursorBlink)
    if (!frame.cursorBlinking || selectionActive) return true
    val now = SystemClock.uptimeMillis()
    if (cursorBlinkAnchorAt == 0L) cursorBlinkAnchorAt = now
    val cycle = CURSOR_BLINK_MS * 2L
    val phase = (now - cursorBlinkAnchorAt).coerceAtLeast(0L) % cycle
    val visible = phase < CURSOR_BLINK_MS
    val remaining = if (visible) CURSOR_BLINK_MS - phase else cycle - phase
    postDelayed(cursorBlink, remaining.coerceAtLeast(16L))
    return visible
  }

  private fun drawCursor(
    canvas: Canvas,
    frame: NativeTerminalEngine.Frame,
    top: Float,
    baseline: Float,
    cellWidth: Float,
    cellHeight: Float,
  ) {
    val col = nativeCursorLastColumn.coerceAtLeast(0)
    val line = frame.lines.getOrNull(nativeCursorLastRow)
    val cellCols = if (line != null && col < line.columns) line.width[col].toInt().coerceAtLeast(1) else 1
    val left = col * cellWidth
    val cursorWidth = cellCols * cellWidth
    val explicitColor = frame.cursorColor
    if (frame.cursorPasswordInput) {
      // Distinctive outline when TTY echo is off (sudo / SSH passphrase prompts).
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = max(2f, 1.8f * density)
      paint.color = HANDLE_COLOR
      canvas.drawRect(left, top, left + cursorWidth, top + cellHeight, paint)
      paint.style = Paint.Style.FILL
      return
    }
    when (frame.cursorStyle) {
      NativeTerminalEngine.CURSOR_STYLE_BAR -> {
        paint.style = Paint.Style.FILL
        paint.color = if (explicitColor != 0) explicitColor else frame.defaultForegroundColor
        canvas.drawRect(left, top, left + max(2f, 2f * density), top + cellHeight, paint)
      }
      NativeTerminalEngine.CURSOR_STYLE_UNDERLINE -> {
        paint.style = Paint.Style.FILL
        paint.color = if (explicitColor != 0) explicitColor else frame.defaultForegroundColor
        canvas.drawRect(left, top + cellHeight - max(2f, 2f * density), left + cursorWidth, top + cellHeight, paint)
      }
      NativeTerminalEngine.CURSOR_STYLE_BLOCK_HOLLOW -> {
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = max(1f, density)
        paint.color = if (explicitColor != 0) explicitColor else frame.defaultForegroundColor
        canvas.drawRect(left, top, left + cursorWidth, top + cellHeight, paint)
        paint.style = Paint.Style.FILL
      }
      else -> {
        val fillColor = if (explicitColor != 0) explicitColor else frame.defaultForegroundColor
        paint.style = Paint.Style.FILL
        paint.color = fillColor
        canvas.drawRect(left, top, left + cursorWidth, top + cellHeight, paint)
        // Redraw the glyph underneath in contrasting color so the character stays crisp.
        if (line != null && col < line.columns) {
          val flags = line.flags[col]
          val text = line.text[col]
          val invisible = flags and NativeTerminalEngine.FLAG_INVISIBLE != 0
          if (!invisible && text.isNotEmpty() && text != " ") {
            val contrastColor = if (line.background[col] != fillColor) line.background[col] else frame.defaultBackgroundColor
            drawNativeText(canvas, text, left, baseline, contrastColor, flags and NATIVE_STYLE_FLAGS)
          }
        }
      }
    }
  }

  /**
   * Full-screen TUIs briefly hide and restore the VT cursor around redraws.
   * Draw a visible cursor immediately at its current position, and ride out
   * short hides at the last visible position so a redraw does not flash the
   * caret. A hide that outlasts the grace period is honoured.
   */
  private fun updateNativeCursor(frame: NativeTerminalEngine.Frame): Boolean {
    if (frame.cursorVisible) {
      nativeCursorHiddenAt = 0L
      if (nativeCursorLastRow != frame.cursorRow || nativeCursorLastColumn != frame.cursorColumn) {
        cursorBlinkAnchorAt = SystemClock.uptimeMillis()
      }
      nativeCursorLastRow = frame.cursorRow
      nativeCursorLastColumn = frame.cursorColumn
      return true
    }
    if (nativeCursorLastRow < 0) return false
    val now = SystemClock.uptimeMillis()
    if (nativeCursorHiddenAt == 0L) nativeCursorHiddenAt = now
    val hiddenFor = now - nativeCursorHiddenAt
    if (hiddenFor < NATIVE_CURSOR_HIDE_GRACE_MS) {
      postInvalidateDelayed(NATIVE_CURSOR_HIDE_GRACE_MS - hiddenFor)
      return true
    }
    nativeCursorLastRow = -1
    nativeCursorLastColumn = -1
    return false
  }

  /** Highlights visible ghostty_search matches, distinguishing the currently selected match. */
  private fun drawSearchMatches(
    canvas: Canvas,
    frame: NativeTerminalEngine.Frame,
    matches: IntArray,
    top: Double,
    cellWidth: Float,
    cellHeight: Float,
  ) {
    val viewHeight = height.toFloat()
    var i = 0
    while (i + 4 < matches.size) {
      val startX = matches[i]
      val startY = matches[i + 1]
      val endX = matches[i + 2]
      val endY = matches[i + 3]
      val isSelected = matches[i + 4] != 0
      i += 5
      for (row in startY..endY) {
        val y = ((row - top) * cellHeight).toFloat()
        if (y + cellHeight <= 0f || y >= viewHeight) continue
        val colStart = if (row == startY) startX else 0
        val colEnd = (if (row == endY) endX else frame.columns - 1) + 1
        if (colEnd <= colStart) continue
        val left = colStart * cellWidth
        val right = colEnd * cellWidth
        paint.style = Paint.Style.FILL
        paint.color = if (isSelected) SEARCH_SELECTED_FILL else SEARCH_MATCH_FILL
        canvas.drawRect(left, y, right, y + cellHeight, paint)
        if (isSelected) {
          paint.style = Paint.Style.STROKE
          paint.strokeWidth = max(1.5f, 1.4f * density)
          paint.color = HANDLE_COLOR
          canvas.drawRect(left, y, right, y + cellHeight, paint)
          paint.style = Paint.Style.FILL
        }
      }
    }
  }

  /** Slim native OSC 9;4 progress bar along the top edge of the terminal. */
  private fun drawProgressBar(canvas: Canvas, frame: NativeTerminalEngine.Frame) {
    val state = frame.progressState
    if (state == NativeTerminalEngine.PROGRESS_NONE || width <= 0) return
    val barHeight = PROGRESS_BAR_HEIGHT_DP * density
    val accent = when (state) {
      NativeTerminalEngine.PROGRESS_ERROR -> PROGRESS_ERROR_COLOR
      NativeTerminalEngine.PROGRESS_PAUSE -> PROGRESS_PAUSE_COLOR
      else -> HANDLE_COLOR
    }
    paint.style = Paint.Style.FILL
    paint.color = withAlpha(accent, 0x2E)
    canvas.drawRect(0f, 0f, width.toFloat(), barHeight, paint)
    paint.color = accent
    if (state == NativeTerminalEngine.PROGRESS_INDETERMINATE) {
      val phase = (SystemClock.uptimeMillis() % PROGRESS_INDETERMINATE_MS) / PROGRESS_INDETERMINATE_MS.toFloat()
      val segW = width * 0.32f
      val left = -segW + (width + segW) * phase
      canvas.drawRect(max(0f, left), 0f, min(width.toFloat(), left + segW), barHeight, paint)
      postInvalidateOnAnimation()
    } else {
      val fraction = if (frame.progressPercent < 0) 1f else (frame.progressPercent.coerceIn(0, 100) / 100f)
      canvas.drawRect(0f, 0f, width * fraction, barHeight, paint)
    }
  }

  private fun notifySearchState(frame: NativeTerminalEngine.Frame) {
    if (lastSearchActive == frame.searchActive &&
      lastSearchTotal == frame.searchTotal &&
      lastSearchIndex == frame.searchIndex
    ) return
    lastSearchActive = frame.searchActive
    lastSearchTotal = frame.searchTotal
    lastSearchIndex = frame.searchIndex
    emit(EVENT_SEARCH_STATE, true, Arguments.createMap().apply {
      putBoolean("active", frame.searchActive)
      putInt("total", frame.searchTotal)
      putInt("index", frame.searchIndex)
    })
  }

  /** Tints the selected cells over the drawn text, one rect per row. */
  private fun drawSelection(
    canvas: Canvas,
    frame: NativeTerminalEngine.Frame,
    selection: IntArray,
    top: Double,
    cellWidth: Float,
    cellHeight: Float,
  ) {
    paint.style = Paint.Style.FILL
    paint.color = SELECTION_COLOR
    // Screen blending tints the dark cells gold but leaves light glyphs
    // bright; a plain wash over them made the selected text hard to read.
    paint.xfermode = SELECTION_BLEND
    for (index in frame.lines.indices) {
      val start = selection[index * 2]
      val end = selection[index * 2 + 1]
      if (start < 0 || end <= start) continue
      val y = ((frame.screenRow(index) - top) * cellHeight).toFloat()
      if (y + cellHeight <= 0f || y >= height) continue
      canvas.drawRect(start * cellWidth, y, end * cellWidth, y + cellHeight, paint)
    }
    paint.xfermode = null
  }

  /** Selection bounds from the immutable frame header (zero UI-thread JNI/locking). */
  private fun boundsFor(frame: NativeTerminalEngine.Frame): IntArray? =
    frame.selectionBounds ?: pendingSelectionBounds

  private fun startHandleCenterX(startX: Float, radius: Float): Float =
    (startX - radius).coerceIn(radius, max(radius, width - radius))

  private fun endHandleCenterX(endX: Float, radius: Float): Float =
    (endX + radius).coerceIn(radius, max(radius, width - radius))

  private fun drawHandles(
    canvas: Canvas,
    frame: NativeTerminalEngine.Frame,
    top: Double,
    cellWidth: Float,
    cellHeight: Float,
  ) {
    val bounds = boundsFor(frame) ?: return
    paint.style = Paint.Style.FILL
    paint.color = HANDLE_COLOR
    val radius = HANDLE_RADIUS_DP * density
    val startX = bounds[0] * cellWidth
    val startY = ((bounds[1] + 1 - top) * cellHeight).toFloat()
    val endX = (bounds[2] + 1) * cellWidth
    val endY = ((bounds[3] + 1 - top) * cellHeight).toFloat()
    // Teardrops whose point touches the selection's outer corner, clamped inside the view.
    if (startY + radius * 2f >= 0f && startY <= height) {
      val cx = startHandleCenterX(startX, radius)
      canvas.drawCircle(cx, startY + radius, radius, paint)
      if (startX >= radius) {
        canvas.drawRect(cx, startY, cx + radius, startY + radius, paint)
      } else {
        canvas.drawRect(cx - radius, startY, cx, startY + radius, paint)
      }
    }
    if (endY + radius * 2f >= 0f && endY <= height) {
      val cx = endHandleCenterX(endX, radius)
      canvas.drawCircle(cx, endY + radius, radius, paint)
      if (endX <= width - radius) {
        canvas.drawRect(cx - radius, endY, cx, endY + radius, paint)
      } else {
        canvas.drawRect(cx, endY, cx + radius, endY + radius, paint)
      }
    }
  }

  /** A thin thumb on the right edge while scrolling, fading out after. */
  private fun drawScrollbar(canvas: Canvas, frame: NativeTerminalEngine.Frame, top: Double) {
    if (frame.alternate) return
    val visible = visibleRows
    val total = max(frame.totalRows.toDouble(), top + visible)
    if (total <= visible + 0.5) return
    val now = SystemClock.uptimeMillis()
    val active = touchMode == TouchMode.SCROLL || (!scroller.isFinished && !flingIsWheel)
    if (active) {
      scrollbarShownAt = now
      removeCallbacks(scrollbarFade)
    }
    val age = now - scrollbarShownAt
    if (scrollbarShownAt == 0L || age > SCROLLBAR_VISIBLE_MS + SCROLLBAR_FADE_MS) return
    val alpha = if (age <= SCROLLBAR_VISIBLE_MS) 1f else 1f - (age - SCROLLBAR_VISIBLE_MS) / SCROLLBAR_FADE_MS.toFloat()
    val viewHeight = height.toFloat()
    val thumb = max(SCROLLBAR_MIN_DP * density, (visible / total * viewHeight).toFloat())
    val position = (top / (total - visible)).coerceIn(0.0, 1.0).toFloat()
    val thumbTop = position * (viewHeight - thumb)
    val width = SCROLLBAR_WIDTH_DP * density
    paint.style = Paint.Style.FILL
    paint.color = withAlpha(SCROLLBAR_COLOR, (0x99 * alpha).roundToInt())
    canvas.drawRoundRect(this.width - width - 2f * density, thumbTop, this.width - 2f * density, thumbTop + thumb, width, width, paint)
    if (!active) {
      if (age < SCROLLBAR_VISIBLE_MS) {
        removeCallbacks(scrollbarFade)
        postDelayed(scrollbarFade, SCROLLBAR_VISIBLE_MS - age)
      } else {
        postInvalidateOnAnimation()
      }
    }
  }

  /** Floating jump-to-bottom button while scrolled up in scrollback. */
  private fun drawJumpToBottomPill(canvas: Canvas, frame: NativeTerminalEngine.Frame, top: Double) {
    val tail = tailTop(frame)
    val show = !following && !frame.alternate && !selectionActive && (tail - top) >= JUMP_PILL_THRESHOLD_ROWS && width > 0 && height > 0
    jumpPillVisible = show
    if (!show) return
    val radius = JUMP_PILL_RADIUS_DP * density
    val margin = JUMP_PILL_MARGIN_DP * density
    val cx = width - margin - radius
    val cy = height - margin - radius
    jumpPillCenterX = cx
    jumpPillCenterY = cy
    jumpPillRadius = radius
    paint.style = Paint.Style.FILL
    paint.color = JUMP_PILL_BG
    canvas.drawCircle(cx, cy, radius, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = max(1f, density)
    paint.color = JUMP_PILL_BORDER
    canvas.drawCircle(cx, cy, radius, paint)
    // Crisp downward chevron arrow.
    val arm = radius * 0.36f
    paint.strokeWidth = max(2f, 1.8f * density)
    paint.strokeCap = Paint.Cap.ROUND
    paint.strokeJoin = Paint.Join.ROUND
    paint.color = HANDLE_COLOR
    canvas.drawLine(cx, cy - arm, cx, cy + arm, paint)
    canvas.drawLine(cx - arm * 0.85f, cy + arm * 0.15f, cx, cy + arm, paint)
    canvas.drawLine(cx + arm * 0.85f, cy + arm * 0.15f, cx, cy + arm, paint)
    paint.style = Paint.Style.FILL
    paint.strokeCap = Paint.Cap.BUTT
  }

  private fun drawEdgeEffects(canvas: Canvas) {
    var needsInvalidate = false
    if (!topEdgeEffect.isFinished) {
      topEdgeEffect.setSize(width, height)
      if (topEdgeEffect.draw(canvas)) needsInvalidate = true
    }
    if (!bottomEdgeEffect.isFinished) {
      val save = canvas.save()
      canvas.translate(width.toFloat(), height.toFloat())
      canvas.rotate(180f)
      bottomEdgeEffect.setSize(width, height)
      if (bottomEdgeEffect.draw(canvas)) needsInvalidate = true
      canvas.restoreToCount(save)
    }
    if (needsInvalidate) postInvalidateOnAnimation()
  }

  /** Transient font-size readout while pinch-zooming. */
  private fun drawZoomPill(canvas: Canvas) {
    if (!zoomActive && SystemClock.uptimeMillis() >= zoomPillHiddenAt) return
    val label = "${fontSizeDp.roundToInt()} pt"
    paint.typeface = boldTypeface
    paint.textSize = 13f * density
    paint.textAlign = Paint.Align.CENTER
    paint.isUnderlineText = false
    paint.isStrikeThruText = false
    val textW = paint.measureText(label)
    val padX = 14f * density
    val padY = 8f * density
    val cx = width * 0.5f
    val cy = 36f * density
    val halfW = textW * 0.5f + padX
    val halfH = 10f * density + padY
    paint.style = Paint.Style.FILL
    paint.color = JUMP_PILL_BG
    canvas.drawRoundRect(cx - halfW, cy - halfH, cx + halfW, cy + halfH, halfH, halfH, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = max(1f, density)
    paint.color = JUMP_PILL_BORDER
    canvas.drawRoundRect(cx - halfW, cy - halfH, cx + halfW, cy + halfH, halfH, halfH, paint)
    paint.style = Paint.Style.FILL
    paint.color = HANDLE_COLOR
    canvas.drawText(label, cx, cy + 4.5f * density, paint)
    paint.textAlign = Paint.Align.LEFT
    paint.textSize = fontSizeDp * density
  }

  // ---------------------------------------------------------------------------
  // Touch
  // ---------------------------------------------------------------------------

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val engine = nativeEngine ?: return super.onTouchEvent(event)
    val current = engine.displayFrame()
    velocityTracker?.addMovement(event)
    lastEvent?.recycle()
    lastEvent = MotionEvent.obtain(event)
    // A second finger means a pinch: claim it before a React Native responder
    // above us can intercept the stream and cancel the zoom.
    if (event.actionMasked == MotionEvent.ACTION_POINTER_DOWN && !selectionActive) claimGesture(event)
    if (event.pointerCount > 1 || zoomActive || touchMode == TouchMode.ZOOM) {
      scaleDetector.onTouchEvent(event)
      if (zoomActive || touchMode == TouchMode.ZOOM) {
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
          touchActive = false
          touchMode = TouchMode.NONE
          releaseGesture(event)
          velocityTracker?.recycle()
          velocityTracker = null
        }
        return true
      }
    } else {
      scaleDetector.onTouchEvent(event)
    }
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        val wasFlinging = !scroller.isFinished
        scroller.forceFinished(true)
        flingDirection = 0
        velocityTracker?.recycle()
        velocityTracker = VelocityTracker.obtain().also { it.addMovement(event) }
        touchActive = true
        followingAtTouchDown = following
        downX = event.x
        downY = event.y
        lastTouchX = event.x
        lastTouchY = event.y
        wheelRemainder = 0f
        if (jumpPillVisible && hypot(event.x - jumpPillCenterX, event.y - jumpPillCenterY) <= jumpPillRadius + 8f * density) {
          touchMode = TouchMode.JUMP_PILL
          claimGesture(event)
          return true
        }
        touchMode = if (wasFlinging) TouchMode.IGNORED else TouchMode.PENDING
        val handle = if (selectionActive) handleAt(current, event.x, event.y) else 0
        if (handle != 0) {
          val bounds = boundsFor(current)
          if (bounds != null) {
            handleFixed = if (handle < 0) intArrayOf(bounds[2], bounds[3]) else intArrayOf(bounds[0], bounds[1])
            val top = viewTop(current)
            val column = if (handle < 0) bounds[0] else bounds[2]
            val row = if (handle < 0) bounds[1] else bounds[3]
            handleOffsetX = (column + 0.5f) * cellWidthPx - event.x
            handleOffsetY = ((row + 0.5 - top) * cellHeightPx).toFloat() - event.y
            lastDragColumn = -1
            lastDragRow = -1
            touchMode = TouchMode.HANDLE
            claimGesture(event)
            hideActionMode()
          }
        } else if (!wasFlinging) {
          postDelayed(longPress, ViewConfiguration.getLongPressTimeout().toLong())
        }
        // Capture scrollback above now, so a drag that starts has rows to show.
        invalidate()
        return true
      }
      MotionEvent.ACTION_MOVE -> {
        val x = event.x
        val y = event.y
        when (touchMode) {
          TouchMode.PENDING, TouchMode.IGNORED -> {
            val dx = x - downX
            val dy = y - downY
            if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
              removeCallbacks(longPress)
              if (abs(dy) >= abs(dx)) {
                touchMode = if (current.alternate) TouchMode.WHEEL else TouchMode.SCROLL
                claimGesture(event)
                // Start from the slop edge so the content does not jump.
                lastTouchY = y - (if (dy > 0) touchSlop else -touchSlop)
              } else {
                touchMode = TouchMode.IGNORED
              }
            }
          }
          else -> Unit
        }
        when (touchMode) {
          TouchMode.SCROLL -> {
            val dy = lastTouchY - y
            val beforeTop = viewTop(current)
            val tail = tailTop(current)
            scrollByRows(dy / cellHeightPx.toDouble())
            if (tail > 0.5 && height > 0) {
              val pull = abs(dy) / height.toFloat()
              if (beforeTop <= 0.01 && dy < 0f) {
                topEdgeEffect.onPull(pull, (x / max(1, width)).coerceIn(0f, 1f))
                postInvalidateOnAnimation()
              } else if (beforeTop >= tail - 0.01 && dy > 0f) {
                bottomEdgeEffect.onPull(pull, 1f - (x / max(1, width)).coerceIn(0f, 1f))
                postInvalidateOnAnimation()
              }
            }
            lastTouchY = y
          }
          TouchMode.WHEEL -> {
            wheel(engine, current, y - lastTouchY, x, y)
            lastTouchY = y
          }
          TouchMode.SELECT, TouchMode.HANDLE -> {
            // A held finger jitters: extend the long-pressed word only once
            // the finger really moves, or a press beside it grabs the gap.
            if (touchMode == TouchMode.SELECT && !selectionDragged) {
              selectionDragged = hypot(x - downX, y - downY) > touchSlop
            }
            if (touchMode == TouchMode.HANDLE || selectionDragged) {
              lastTouchX = x
              lastTouchY = y
              dragSelectionTo(x, y)
              updateAutoScroll(y)
            }
          }
          else -> Unit
        }
        return true
      }
      MotionEvent.ACTION_UP -> {
        removeCallbacks(longPress)
        touchActive = false
        autoScrollRowsPerSec = 0.0
        autoScrollLastNanos = 0L
        lastDragColumn = -1
        lastDragRow = -1
        dismissMagnifier()
        topEdgeEffect.onRelease()
        bottomEdgeEffect.onRelease()
        val mode = touchMode
        touchMode = TouchMode.NONE
        when (mode) {
          TouchMode.JUMP_PILL -> {
            if (jumpPillVisible && hypot(event.x - jumpPillCenterX, event.y - jumpPillCenterY) <= jumpPillRadius + 16f * density) {
              following = true
              flingDirection = 0
              scroller.forceFinished(true)
              performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
            }
          }
          TouchMode.PENDING -> onTap(engine, current, event.x, event.y)
          TouchMode.SCROLL, TouchMode.WHEEL -> {
            val tracker = velocityTracker
            tracker?.computeCurrentVelocity(1000, maxFlingVelocity.toFloat())
            val velocity = tracker?.yVelocity ?: 0f
            if (abs(velocity) > minFlingVelocity) fling(current, velocity, mode == TouchMode.WHEEL)
          }
          TouchMode.SELECT, TouchMode.HANDLE -> {
            handleFixed = null
            showActionMode()
          }
          else -> Unit
        }
        releaseGesture(event)
        velocityTracker?.recycle()
        velocityTracker = null
        invalidate()
        return true
      }
      MotionEvent.ACTION_CANCEL -> {
        removeCallbacks(longPress)
        touchActive = false
        autoScrollRowsPerSec = 0.0
        autoScrollLastNanos = 0L
        lastDragColumn = -1
        lastDragRow = -1
        dismissMagnifier()
        topEdgeEffect.onRelease()
        bottomEdgeEffect.onRelease()
        if (touchMode == TouchMode.SELECT || touchMode == TouchMode.HANDLE) showActionMode()
        touchMode = TouchMode.NONE
        handleFixed = null
        releaseGesture(event)
        velocityTracker?.recycle()
        velocityTracker = null
        invalidate()
        return true
      }
    }
    return true
  }

  /** Handles physical mouse/trackpad scroll wheel and secondary/middle clicks (DeX, tablets, BT mice). */
  override fun onGenericMotionEvent(event: MotionEvent): Boolean {
    val engine = nativeEngine ?: return super.onGenericMotionEvent(event)
    if (!event.isFromSource(InputDevice.SOURCE_CLASS_POINTER)) return super.onGenericMotionEvent(event)
    val current = engine.displayFrame()
    when (event.actionMasked) {
      MotionEvent.ACTION_SCROLL -> {
        val vscroll = event.getAxisValue(MotionEvent.AXIS_VSCROLL)
        if (vscroll != 0f) {
          if (current.alternate || current.mouseTracking) {
            wheel(engine, current, vscroll * cellHeightPx * WHEEL_ROWS_PER_TICK, event.x, event.y)
          } else {
            scrollByRows((-vscroll * MOUSE_WHEEL_SCROLL_ROWS).toDouble())
            scrollbarShownAt = SystemClock.uptimeMillis()
          }
          return true
        }
      }
      MotionEvent.ACTION_BUTTON_PRESS, MotionEvent.ACTION_BUTTON_RELEASE -> {
        val pressed = event.actionMasked == MotionEvent.ACTION_BUTTON_PRESS
        val btn = when (event.actionButton) {
          MotionEvent.BUTTON_SECONDARY -> MOUSE_RIGHT
          MotionEvent.BUTTON_TERTIARY -> MOUSE_MIDDLE
          else -> 0
        }
        if (btn != 0) {
          if (current.mouseTracking) {
            val (column, screenRow) = cellAt(current, event.x, event.y)
            val row = screenRow - current.activeTop
            if (row in 0 until current.rows) {
              val bytes = engine.withNativeHandle { h ->
                TerminalPtyJni.nativeEngineEncodeMouse(
                  h, column.toFloat(), row.toFloat(), btn, if (pressed) MOUSE_PRESS else MOUSE_RELEASE, 0,
                )
              }
              if (bytes != null && bytes.isNotEmpty()) {
                nativeSessionId?.let { NativeTerminalEngineRegistry.writeInput(it, bytes, userInput = false) }
              }
            }
          } else if (pressed && btn == MOUSE_RIGHT) {
            pasteClipboard(engine)
          }
          return true
        }
      }
    }
    return super.onGenericMotionEvent(event)
  }

  /** Takes the gesture from React Native's responders and any scrolling parent. */
  private fun claimGesture(event: MotionEvent) {
    parent?.requestDisallowInterceptTouchEvent(true)
    if (gestureClaimed) return
    gestureClaimed = true
    NativeGestureUtil.notifyNativeGestureStarted(this, event)
  }

  private fun releaseGesture(event: MotionEvent) {
    if (!gestureClaimed) return
    gestureClaimed = false
    NativeGestureUtil.notifyNativeGestureEnded(this, event)
  }

  private fun scrollByRows(rows: Double) {
    val current = nativeEngine?.displayFrame() ?: return
    if (current.alternate || rows == 0.0) return
    val top = viewTop(current)
    val tail = tailTop(current)
    val next = (top + rows).coerceIn(0.0, max(0.0, tail))
    following = next >= tail
    scrollTop = next
    invalidate()
  }

  private fun fling(frame: NativeTerminalEngine.Frame, velocityY: Float, wheel: Boolean) {
    val cellHeight = cellHeightPx
    flingIsWheel = wheel
    flingDirection = if (velocityY > 0f) -1 else 1
    if (wheel) {
      flingLastY = 0
      scroller.fling(0, 0, 0, velocityY.roundToInt(), 0, 0, Int.MIN_VALUE / 2, Int.MAX_VALUE / 2)
    } else {
      val top = viewTop(frame)
      val start = (top * cellHeight).roundToInt()
      val max = (tailTop(frame) * cellHeight).roundToInt()
      scroller.fling(0, start, 0, -velocityY.roundToInt(), 0, 0, 0, max)
    }
    postInvalidateOnAnimation()
  }

  override fun computeScroll() {
    if (!scroller.computeScrollOffset()) {
      flingDirection = 0
      return
    }
    val engine = nativeEngine ?: return
    val current = engine.displayFrame()
    if (flingIsWheel) {
      val y = scroller.currY
      wheel(engine, current, (y - flingLastY).toFloat(), lastTouchX, lastTouchY)
      flingLastY = y
      if (abs(scroller.currVelocity) < minFlingVelocity) {
        scroller.forceFinished(true)
        flingDirection = 0
      }
    } else if (current.alternate) {
      scroller.forceFinished(true)
      flingDirection = 0
    } else {
      val tail = tailTop(current)
      val raw = scroller.currY / cellHeightPx.toDouble()
      val next = raw.coerceIn(0.0, max(0.0, tail))
      val velocity = abs(scroller.currVelocity).roundToInt()
      if (tail > 0.5 && velocity > 0) {
        if (raw <= 0.0 && flingDirection < 0 && topEdgeEffect.isFinished) {
          topEdgeEffect.onAbsorb(velocity)
        } else if (raw >= tail - FOLLOW_EPSILON_ROWS && flingDirection > 0 && bottomEdgeEffect.isFinished) {
          bottomEdgeEffect.onAbsorb(velocity)
        }
      }
      following = next >= tail - FOLLOW_EPSILON_ROWS
      scrollTop = next
      if (following) {
        scroller.forceFinished(true)
        flingDirection = 0
      }
    }
    postInvalidateOnAnimation()
  }

  /**
   * A drag on a full-screen app: wheel events when it tracks the mouse, arrow
   * keys when it asked for them (mode 1007), otherwise Page Up/Down. [deltaY]
   * is the finger's movement; down shows earlier content.
   */
  private fun wheel(engine: NativeTerminalEngine, frame: NativeTerminalEngine.Frame, deltaY: Float, x: Float, y: Float) {
    val lineStep = cellHeightPx * WHEEL_ROWS_PER_TICK
    val step = if (frame.mouseTracking || frame.mouseAlternateScroll) lineStep else max(lineStep, height / 2f)
    wheelRemainder += deltaY
    var ticks = (wheelRemainder / step).toInt()
    if (ticks == 0) return
    wheelRemainder -= ticks * step
    ticks = ticks.coerceIn(-MAX_TICKS_PER_FRAME, MAX_TICKS_PER_FRAME)
    val up = ticks > 0
    val count = abs(ticks)
    val bytes = engine.withNativeHandle { h ->
      val column = (x / cellWidthPx).toInt().coerceIn(0, frame.columns - 1)
      val row = (y / cellHeightPx + (tailTop(frame) - frame.activeTop)).toInt().coerceIn(0, frame.rows - 1)
      val one = when {
        frame.mouseTracking -> TerminalPtyJni.nativeEngineEncodeMouse(
          h, column.toFloat(), row.toFloat(), if (up) MOUSE_WHEEL_UP else MOUSE_WHEEL_DOWN, MOUSE_PRESS, 0,
        )
        frame.mouseAlternateScroll -> TerminalPtyJni.nativeEngineEncodeKey(h, if (up) KEY_ARROW_UP else KEY_ARROW_DOWN, 0, KEY_PRESS, null)
        else -> TerminalPtyJni.nativeEngineEncodeKey(h, if (up) KEY_PAGE_UP else KEY_PAGE_DOWN, 0, KEY_PRESS, null)
      } ?: return@withNativeHandle null
      ByteArray(one.size * count) { one[it % one.size] }
    } ?: return
    nativeSessionId?.let { NativeTerminalEngineRegistry.writeInput(it, bytes, userInput = false) }
  }

  private fun onTap(engine: NativeTerminalEngine, frame: NativeTerminalEngine.Frame, x: Float, y: Float) {
    if (selectionActive) {
      clearSelection()
      return
    }
    val (column, screenRow) = cellAt(frame, x, y)
    val index = frame.frameRow(screenRow)
    val url = if (index in frame.lines.indices) NativeTerminalLinks.urlAt(engine, frame, index, column) else null
    if (!url.isNullOrEmpty()) {
      emit(EVENT_LINK, false, Arguments.createMap().apply { putString("url", url) })
      return
    }
    if (frame.mouseTracking) {
      // Apps that track the mouse (opencode, htop, claude) expect coordinates
      // relative to the active screen grid, not the scrollback viewport.
      val row = screenRow - frame.activeTop
      if (row in 0 until frame.rows) {
        val bytes = engine.withNativeHandle { h ->
          val press = TerminalPtyJni.nativeEngineEncodeMouse(h, column.toFloat(), row.toFloat(), MOUSE_LEFT, MOUSE_PRESS, 0)
          val release = TerminalPtyJni.nativeEngineEncodeMouse(h, column.toFloat(), row.toFloat(), MOUSE_LEFT, MOUSE_RELEASE, 0)
          (press ?: ByteArray(0)) + (release ?: ByteArray(0))
        }
        if (bytes != null && bytes.isNotEmpty()) {
          nativeSessionId?.let { NativeTerminalEngineRegistry.writeInput(it, bytes, userInput = false) }
        }
      }
    }
    emit(EVENT_TAP, false, Arguments.createMap())
  }

  /** (column, screen row) under a point of the view. */
  private fun cellAt(frame: NativeTerminalEngine.Frame, x: Float, y: Float): Pair<Int, Int> {
    val column = floor(x / cellWidthPx).toInt().coerceIn(0, (frame.columns - 1).coerceAtLeast(0))
    val screenRow = floor(viewTop(frame) + y / cellHeightPx).toInt().coerceIn(0, (frame.totalRows - 1).coerceAtLeast(0))
    return column to screenRow
  }

  // ---------------------------------------------------------------------------
  // Selection
  // ---------------------------------------------------------------------------

  private fun onLongPress() {
    if (touchMode != TouchMode.PENDING) return
    val engine = nativeEngine ?: return
    val current = engine.displayFrame()
    val (column, screenRow) = cellAt(current, downX, downY)
    // Hold the view still while selecting, even if output keeps arriving.
    if (!current.alternate) {
      scrollTop = viewTop(current)
      following = false
    }
    selectionStartFrame = current
    val word = engine.selectWord(column, screenRow) ?: return
    anchorStart = intArrayOf(word[0], word[1])
    anchorEnd = intArrayOf(word[2], word[3])
    pendingSelectionBounds = word
    selectionDragged = false
    lastDragColumn = -1
    lastDragRow = -1
    touchMode = TouchMode.SELECT
    performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    lastEvent?.let(::claimGesture)
    setSelectionActive(true)
    invalidate()
  }

  private fun dragSelectionTo(x: Float, y: Float) {
    val engine = nativeEngine ?: return
    val current = engine.displayFrame()
    val fixed = handleFixed
    val handleDrag = touchMode == TouchMode.HANDLE && fixed != null
    val targetX = if (handleDrag) x + handleOffsetX else x
    val targetY = if (handleDrag) y + handleOffsetY else y
    val (column, screenRow) = cellAt(current, targetX.coerceAtLeast(0f), targetY.coerceIn(0f, height - 1f))
    showMagnifier(targetX.coerceIn(0f, width.toFloat()), targetY.coerceIn(0f, height.toFloat()))
    if (column == lastDragColumn && screenRow == lastDragRow) return
    lastDragColumn = column
    lastDragRow = screenRow
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      performHapticFeedback(HapticFeedbackConstants.TEXT_HANDLE_MOVE)
    } else {
      performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
    }
    if (handleDrag) {
      engine.selectRange(fixed[0], fixed[1], column, screenRow)
    } else {
      val start = anchorStart ?: return
      val end = anchorEnd ?: return
      when {
        before(column, screenRow, start[0], start[1]) -> engine.selectRange(end[0], end[1], column, screenRow)
        before(end[0], end[1], column, screenRow) -> engine.selectRange(start[0], start[1], column, screenRow)
        else -> engine.selectRange(start[0], start[1], end[0], end[1])
      }
    }
  }

  private fun showMagnifier(x: Float, y: Float) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || width <= 0 || height <= 0) return
    val mag = magnifier ?: createMagnifier().also { magnifier = it }
    runCatching { mag.show(x, y) }
  }

  private fun createMagnifier(): Magnifier = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
    Magnifier.Builder(this)
      .setSize((108f * density).roundToInt(), (48f * density).roundToInt())
      .setInitialZoom(1.6f)
      .setDefaultSourceToMagnifierOffset(0, -(64f * density).roundToInt())
      .build()
  } else {
    @Suppress("DEPRECATION")
    Magnifier(this)
  }

  private fun dismissMagnifier() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
    magnifier?.let { runCatching { it.dismiss() } }
  }

  private fun before(column: Int, row: Int, otherColumn: Int, otherRow: Int): Boolean =
    row < otherRow || (row == otherRow && column < otherColumn)

  /** Scrolls at a refresh-rate-independent speed while a selection drag sits near the top or bottom edge. */
  private fun updateAutoScroll(y: Float) {
    val edge = cellHeightPx * 2f
    val next = when {
      edge <= 0f -> 0.0
      y < edge -> {
        val ratio = ((edge - y) / edge).coerceIn(0f, 1f).toDouble()
        -(AUTO_SCROLL_MIN_ROWS_PER_SEC + (AUTO_SCROLL_MAX_ROWS_PER_SEC - AUTO_SCROLL_MIN_ROWS_PER_SEC) * ratio)
      }
      y > height - edge -> {
        val ratio = ((y - (height - edge)) / edge).coerceIn(0f, 1f).toDouble()
        AUTO_SCROLL_MIN_ROWS_PER_SEC + (AUTO_SCROLL_MAX_ROWS_PER_SEC - AUTO_SCROLL_MIN_ROWS_PER_SEC) * ratio
      }
      else -> 0.0
    }
    val wasIdle = autoScrollRowsPerSec == 0.0
    autoScrollRowsPerSec = next
    if (next != 0.0 && wasIdle) {
      autoScrollLastNanos = System.nanoTime()
      postOnAnimation(autoScroll)
    }
  }

  /** -1 for the start handle under the point, 1 for the end handle, else 0. */
  private fun handleAt(frame: NativeTerminalEngine.Frame, x: Float, y: Float): Int {
    val bounds = boundsFor(frame) ?: return 0
    val top = viewTop(frame)
    val radius = HANDLE_RADIUS_DP * density
    val slop = HANDLE_TOUCH_DP * density
    val startX = startHandleCenterX(bounds[0] * cellWidthPx, radius)
    val startY = ((bounds[1] + 1 - top) * cellHeightPx).toFloat() + radius
    val endX = endHandleCenterX((bounds[2] + 1) * cellWidthPx, radius)
    val endY = ((bounds[3] + 1 - top) * cellHeightPx).toFloat() + radius
    val toStart = hypot(x - startX, y - startY)
    val toEnd = hypot(x - endX, y - endY)
    return when {
      toEnd <= slop && toEnd <= toStart -> 1
      toStart <= slop -> -1
      else -> 0
    }
  }

  private fun setSelectionActive(active: Boolean) {
    if (selectionActive == active) return
    selectionActive = active
    emit(EVENT_SELECTION, false, Arguments.createMap().apply { putBoolean("active", active) })
  }

  /** Forgets the selection UI; the caller clears the engine's selection if needed. */
  private fun endSelectionUi() {
    anchorStart = null
    anchorEnd = null
    handleFixed = null
    selectionStartFrame = null
    pendingSelectionBounds = null
    lastDragColumn = -1
    lastDragRow = -1
    autoScrollRowsPerSec = 0.0
    autoScrollLastNanos = 0L
    dismissMagnifier()
    if (touchMode == TouchMode.SELECT || touchMode == TouchMode.HANDLE) touchMode = TouchMode.IGNORED
    setSelectionActive(false)
    actionMode?.let {
      actionMode = null
      it.finish()
    }
    invalidate()
  }

  private fun hideActionMode() {
    val mode = actionMode ?: return
    restartingActionMode = true
    actionMode = null
    mode.finish()
    restartingActionMode = false
  }

  private fun showActionMode() {
    if (!selectionActive || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
    actionMode?.let {
      it.invalidateContentRect()
      return
    }
    actionMode = startActionMode(selectionToolbar, ActionMode.TYPE_FLOATING)
  }

  private val selectionToolbar = object : ActionMode.Callback2() {
    override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
      menu.add(Menu.NONE, MENU_COPY, 0, android.R.string.copy).setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
      menu.add(Menu.NONE, MENU_OPEN, 1, "Open").setShowAsAction(MenuItem.SHOW_AS_ACTION_IF_ROOM)
      menu.add(Menu.NONE, MENU_SHARE, 2, "Share").setShowAsAction(MenuItem.SHOW_AS_ACTION_IF_ROOM)
      menu.add(Menu.NONE, MENU_SELECT_ALL, 3, android.R.string.selectAll).setShowAsAction(MenuItem.SHOW_AS_ACTION_IF_ROOM)
      menu.add(Menu.NONE, MENU_PASTE, 4, android.R.string.paste).setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER)
      return true
    }

    override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean {
      val text = nativeEngine?.selectionText()?.trim().orEmpty()
      menu.findItem(MENU_OPEN)?.isVisible = text.isNotEmpty() && NativeTerminalLinks.isTrustedUrl(text)
      menu.findItem(MENU_SHARE)?.isVisible = text.isNotEmpty()
      return true
    }

    override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
      val engine = nativeEngine ?: return false
      when (item.itemId) {
        MENU_COPY -> {
          copyToClipboard(engine.selectionText().orEmpty())
          clearSelection()
        }
        MENU_OPEN -> {
          val url = engine.selectionText()?.trim().orEmpty()
          if (url.isNotEmpty() && NativeTerminalLinks.isTrustedUrl(url)) {
            emit(EVENT_LINK, false, Arguments.createMap().apply { putString("url", url) })
          }
          clearSelection()
        }
        MENU_SHARE -> {
          val text = engine.selectionText().orEmpty()
          if (text.isNotEmpty()) shareText(text)
          clearSelection()
        }
        MENU_SELECT_ALL -> {
          engine.selectAll()
          pendingSelectionBounds = null
          mode.invalidate()
          mode.invalidateContentRect()
          invalidate()
        }
        MENU_PASTE -> {
          pasteClipboard(engine)
          clearSelection()
        }
        else -> return false
      }
      return true
    }

    override fun onDestroyActionMode(mode: ActionMode) {
      if (actionMode === mode) actionMode = null
      // Dismissing the toolbar (a tap elsewhere, Back) ends the selection.
      if (!restartingActionMode && selectionActive && touchMode != TouchMode.SELECT && touchMode != TouchMode.HANDLE) {
        clearSelection()
      }
    }

    override fun onGetContentRect(mode: ActionMode, view: View, outRect: Rect) {
      val current = nativeEngine?.displayFrame()
      val bounds = current?.let(::boundsFor)
      if (current == null || bounds == null) {
        outRect.set(0, 0, width, height / 2)
        return
      }
      val top = viewTop(current)
      val startY = ((bounds[1] - top) * cellHeightPx).toInt().coerceIn(0, height)
      val endY = ((bounds[3] + 1 - top) * cellHeightPx).toInt().coerceIn(startY, height)
      val left = if (bounds[1] == bounds[3]) (bounds[0] * cellWidthPx).toInt() else 0
      val right = if (bounds[1] == bounds[3]) ((bounds[2] + 1) * cellWidthPx).toInt() else width
      outRect.set(left, startY, right.coerceAtLeast(left + 1), endY.coerceAtLeast(startY + 1))
    }
  }

  private fun copyToClipboard(text: String) {
    if (text.isEmpty()) return
    val copied = runCatching {
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("Terminal", text))
    }.isSuccess
    // Android 13+ shows its own copied-text preview.
    if (copied && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      Toast.makeText(context, "Copied", Toast.LENGTH_SHORT).show()
    }
  }

  private fun shareText(text: String) {
    runCatching {
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
      }
      val chooser = Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(chooser)
    }
  }

  private fun pasteClipboard(engine: NativeTerminalEngine) {
    val id = nativeSessionId ?: return
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    val text = runCatching { clipboard.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString() }.getOrNull()
    if (text.isNullOrEmpty()) return
    val bytes = engine.withNativeHandle { h -> TerminalPtyJni.nativeEngineEncodePaste(h, text) } ?: return
    if (bytes.isNotEmpty()) NativeTerminalEngineRegistry.writeInput(id, bytes)
  }

  // ---------------------------------------------------------------------------
  // Events to React Native
  // ---------------------------------------------------------------------------

  private fun emit(name: String, coalesce: Boolean, data: WritableMap) {
    if (id == NO_ID) return
    val reactContext = context as? ThemedReactContext ?: return
    UIManagerHelper.getEventDispatcher(reactContext)?.dispatchEvent(
      TerminalCanvasEvent(UIManagerHelper.getSurfaceId(this), id, name, coalesce, data),
    )
  }

  /** Tells React Native when the kind of screen changes; never per output line. */
  private fun notifyNativeFrameMeta(frame: NativeTerminalEngine.Frame) {
    val hasContent = frame.hasVisibleContent
    if (lastMetaAlternate == frame.alternate && lastMetaHasContent == hasContent &&
      lastMetaMouseTracking == frame.mouseTracking && lastMetaMouseSgr == frame.mouseSgr) return
    lastMetaAlternate = frame.alternate
    lastMetaHasContent = hasContent
    lastMetaMouseTracking = frame.mouseTracking
    lastMetaMouseSgr = frame.mouseSgr
    emit(EVENT_FRAME_META, true, Arguments.createMap().apply {
      putBoolean("alternate", frame.alternate)
      putInt("contentRows", frame.contentRows)
      putInt("rows", frame.rows)
      putInt("cursorRow", frame.cursorRow)
      putInt("lastContentRow", if (hasContent) frame.lastContentRow else -1)
      putBoolean("mouseTracking", frame.mouseTracking)
      putBoolean("mouseSgr", frame.mouseSgr)
    })
  }

  // ---------------------------------------------------------------------------
  // JS snapshot frames (no native session)
  // ---------------------------------------------------------------------------

  /**
   * Updates [visibleRect] to the part of this view that can be on screen,
   * padded by one viewport on each side. Falls back to the full view.
   */
  private fun updateVisibleRect() {
    if (!getLocalVisibleRect(visibleRect) || visibleRect.height() <= 0) {
      visibleRect.set(0, 0, width, height)
    } else {
      val pad = visibleRect.height()
      visibleRect.top -= pad
      visibleRect.bottom += pad
    }
  }

  private fun drawLoading(canvas: Canvas, text: String, density: Float) {
    val centerX = width / 2f
    val centerY = height / 2f
    val spinnerRadius = 10f * density
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2f * density
    paint.strokeCap = Paint.Cap.ROUND
    paint.color = Color.parseColor("#F2F4F5")
    val sweep = ((SystemClock.uptimeMillis() % LOADING_SPIN_PERIOD_MS) / LOADING_SPIN_PERIOD_MS.toFloat()) * 360f
    canvas.drawArc(
      centerX - spinnerRadius,
      centerY - 22f * density - spinnerRadius,
      centerX + spinnerRadius,
      centerY - 22f * density + spinnerRadius,
      sweep,
      275f,
      false,
      paint,
    )
    paint.style = Paint.Style.FILL
    paint.strokeCap = Paint.Cap.BUTT
    paint.typeface = normalTypeface
    paint.textSize = fontSizeDp * density
    paint.textAlign = Paint.Align.CENTER
    paint.isUnderlineText = false
    paint.isStrikeThruText = false
    paint.color = Color.parseColor("#F2F4F5")
    canvas.drawText(text, centerX, centerY + 12f * density, paint)
    paint.textAlign = Paint.Align.LEFT
  }

  private fun drawLine(canvas: Canvas, line: Line, row: Int, cellWidth: Float, cellHeight: Float, rowTop: Float, baseline: Float) {
    runText.setLength(0)
    var runStartColumn = -1
    var runColumns = 0
    var runStyle: TextStyle? = null

    fun flushRun() {
      val style = runStyle
      if (style != null && runText.isNotEmpty()) drawText(canvas, runText.toString(), runStartColumn * cellWidth, baseline, style)
      runText.setLength(0)
      runStartColumn = -1
      runColumns = 0
      runStyle = null
    }

    for (cell in line.cells) {
      val linked = linksByRow[row]?.any { cell.column < it.endColumn && cell.column + cell.width > it.startColumn } == true
      val background = cell.background
      if (background != backgroundColor) {
        paint.style = Paint.Style.FILL
        paint.color = background
        canvas.drawRect(cell.column * cellWidth, rowTop, (cell.column + cell.width) * cellWidth, rowTop + cellHeight, paint)
      }
      val visibleText = if (cell.invisible) " ".repeat(cell.width.coerceAtLeast(1)) else cell.text.ifEmpty { " " }
      if (visibleText.isEmpty()) continue
      val textStyle = TextStyle(
        foreground = if (linked) linkForeground else cell.foreground,
        bold = cell.bold,
        italic = cell.italic,
        dim = cell.dim,
        underline = cell.underline || linked,
        strikethrough = cell.strikethrough,
      )
      if (visibleText == " " && background == backgroundColor && !textStyle.underline && !textStyle.strikethrough) continue
      val canBatch = cell.width == 1 && visibleText.length == 1 && visibleText[0].code in 0x20..0x7e &&
        runStyle == textStyle && runStartColumn + runColumns == cell.column
      if (canBatch) {
        runText.append(visibleText)
        runColumns += 1
      } else {
        flushRun()
        if (cell.width == 1 && visibleText.length == 1 && visibleText[0].code in 0x20..0x7e) {
          runText.append(visibleText)
          runStartColumn = cell.column
          runColumns = 1
          runStyle = textStyle
        } else {
          drawText(canvas, visibleText, cell.column * cellWidth, baseline, textStyle)
        }
      }
    }
    flushRun()
  }

  /**
   * Paints a row's non-default backgrounds before its text, one rect per run
   * of adjacent same-colored cells instead of one per cell (TUI status bars
   * and selections are usually a single run).
   */
  private fun drawNativeBackgrounds(
    canvas: Canvas,
    line: NativeTerminalEngine.FrameRow,
    columns: Int,
    defaultBackground: Int,
    cellWidth: Float,
    top: Float,
    bottom: Float,
  ) {
    var runStart = -1
    var runEnd = -1
    var runColor = 0
    paint.style = Paint.Style.FILL
    for (column in 0..columns) {
      val width = if (column < columns) line.width[column].toInt() else 0
      // Zero-width cells are the trailing halves of wide glyphs, already
      // covered by the lead cell's width.
      if (column < columns && width <= 0) continue
      val color = if (column < columns) line.background[column] else defaultBackground
      if (runStart >= 0 && (color != runColor || column != runEnd)) {
        paint.color = runColor
        canvas.drawRect(runStart * cellWidth, top, runEnd * cellWidth, bottom, paint)
        runStart = -1
      }
      if (column < columns && color != defaultBackground) {
        if (runStart < 0) {
          runStart = column
          runColor = color
        }
        runEnd = column + width
      }
    }
  }

  /**
   * Draws one row with at most one text draw per run of same-styled ASCII
   * cells. Styles are compared as (foreground, flags) primitives so the per
   * cell loop does not allocate. Inverse video is already resolved in the
   * row snapshot, so its colours are drawn as they are.
   */
  private fun drawNativeLine(
    canvas: Canvas,
    line: NativeTerminalEngine.FrameRow,
    rowLinks: IntArray,
    frameColumns: Int,
    defaultBackground: Int,
    cellWidth: Float,
    cellHeight: Float,
    rowTop: Float,
    baseline: Float,
  ) {
    runText.setLength(0)
    var runStartColumn = -1
    var runForeground = 0
    var runFlags = 0
    // Plain spaces inside a run paint nothing, so they only join the run
    // when more same-styled text follows; trailing spaces are never drawn.
    var pendingSpaces = 0

    fun flushRun() {
      if (runText.isNotEmpty()) drawNativeText(canvas, runText, runStartColumn * cellWidth, baseline, runForeground, runFlags)
      runText.setLength(0)
      runStartColumn = -1
      pendingSpaces = 0
    }

    // Link ranges are sorted [start, end) column pairs cached on the row, so
    // one cursor walks them alongside the cells. A linked cell only swaps its
    // (foreground, flags) style key, keeping links and plain text batched.
    var linkIndex = 0
    var rowHasDecorations = false
    // A skin-tone modifier or second flag letter already drawn with the cell before it.
    var joinedColumn = -1
    // Scrollback rows keep the width they were captured at.
    val columns = min(frameColumns, line.columns)
    drawNativeBackgrounds(canvas, line, columns, defaultBackground, cellWidth, rowTop, rowTop + cellHeight)
    for (column in 0 until columns) {
      val width = line.width[column].toInt()
      if (width <= 0) continue
      while (linkIndex < rowLinks.size && rowLinks[linkIndex + 1] <= column) linkIndex += 2
      val rawFlags = line.flags[column]
      val linked = (linkIndex < rowLinks.size && rowLinks[linkIndex] <= column) ||
        rawFlags and NativeTerminalEngine.FLAG_HYPERLINK != 0
      val hasUnderline = linked || rawFlags and NativeTerminalEngine.FLAG_UNDERLINE != 0
      val hasOverline = line.hasOverline(column)
      if (hasUnderline || hasOverline) rowHasDecorations = true
      if (column == joinedColumn) continue
      // Underlines & overlines are drawn as crisp vector passes below so
      // undercurl / double / dotted / dashed and SGR 58 colors work cleanly.
      val cellFlags = rawFlags and NATIVE_TEXT_STYLE_FLAGS
      val cellForeground = if (linked) linkForeground else line.foreground[column]
      val invisible = rawFlags and NativeTerminalEngine.FLAG_INVISIBLE != 0
      val text = line.text[column]
      val blank = invisible || text.isEmpty() || text == " "
      if (blank && cellFlags and NativeTerminalEngine.FLAG_STRIKETHROUGH == 0) {
        if (runText.isNotEmpty() && runFlags and NativeTerminalEngine.FLAG_STRIKETHROUGH == 0 &&
          runStartColumn + runText.length + pendingSpaces == column
        ) {
          pendingSpaces += width
        } else {
          flushRun()
        }
        continue
      }
      val ascii = width == 1 && text.length == 1 && text[0].code in 0x20..0x7e
      if (blank || ascii) {
        if (runText.isNotEmpty() && (runForeground != cellForeground || runFlags != cellFlags ||
            runStartColumn + runText.length + pendingSpaces != column)
        ) flushRun()
        repeat(pendingSpaces) { runText.append(' ') }
        pendingSpaces = 0
        if (runText.isEmpty()) {
          runStartColumn = column
          runForeground = cellForeground
          runFlags = cellFlags
        }
        if (blank) repeat(width) { runText.append(' ') } else runText.append(text[0])
        if (width != 1) flushRun()
      } else {
        flushRun()
        val drawColor = if (cellFlags and NativeTerminalEngine.FLAG_DIM != 0) withAlpha(cellForeground, 0x80) else cellForeground
        val drewBox = width == 1 && text.length == 1 && cellFlags and NativeTerminalEngine.FLAG_STRIKETHROUGH == 0 &&
          TerminalBoxDrawing.draw(canvas, paint, text[0], column * cellWidth, rowTop, cellWidth, cellHeight, drawColor, density)
        if (!drewBox) {
          val joined = NativeEmojiJoin.joinedColumn(line.text, line.width, column, columns)
          val glyph = if (joined >= 0) {
            joinedColumn = joined
            text + line.text[joined]
          } else {
            text
          }
          drawNativeText(canvas, glyph, column * cellWidth, baseline, cellForeground, cellFlags)
        }
      }
    }
    flushRun()
    if (rowHasDecorations) {
      drawNativeDecorations(canvas, line, rowLinks, columns, cellWidth, cellHeight, rowTop, baseline)
    }
  }

  /** Draws SGR 4:1..4:5 underlines (single, double, curly, dotted, dashed), SGR 58 underline colors, and overlines. */
  private fun drawNativeDecorations(
    canvas: Canvas,
    line: NativeTerminalEngine.FrameRow,
    rowLinks: IntArray,
    columns: Int,
    cellWidth: Float,
    cellHeight: Float,
    rowTop: Float,
    baseline: Float,
  ) {
    val ulColors = line.underlineColor
    val stroke = max(1f, density * 0.9f)
    val ulY = min(rowTop + cellHeight - stroke * 1.5f, baseline + max(2f, density * 1.8f))
    val olY = rowTop + stroke * 0.6f
    var linkIndex = 0

    var ulStart = -1
    var ulEnd = -1
    var ulStyle = NativeTerminalEngine.UNDERLINE_NONE
    var ulColor = 0

    fun flushUnderline() {
      if (ulStart < 0 || ulEnd <= ulStart) return
      drawUnderlineSpan(canvas, ulStart * cellWidth, ulEnd * cellWidth, ulY, rowTop + cellHeight, stroke, ulStyle, ulColor)
      ulStart = -1
    }

    var olStart = -1
    var olEnd = -1
    var olColor = 0

    fun flushOverline() {
      if (olStart < 0 || olEnd <= olStart) return
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = stroke
      paint.color = olColor
      canvas.drawLine(olStart * cellWidth, olY, olEnd * cellWidth, olY, paint)
      paint.style = Paint.Style.FILL
      olStart = -1
    }

    for (column in 0 until columns) {
      val width = line.width[column].toInt()
      if (width <= 0) continue
      while (linkIndex < rowLinks.size && rowLinks[linkIndex + 1] <= column) linkIndex += 2
      val rawFlags = line.flags[column]
      val linked = (linkIndex < rowLinks.size && rowLinks[linkIndex] <= column) ||
        rawFlags and NativeTerminalEngine.FLAG_HYPERLINK != 0
      val style = if (rawFlags and NativeTerminalEngine.FLAG_UNDERLINE != 0) {
        line.underlineStyle(column)
      } else if (linked) {
        NativeTerminalEngine.UNDERLINE_SINGLE
      } else {
        NativeTerminalEngine.UNDERLINE_NONE
      }
      val fg = if (linked) linkForeground else line.foreground[column]
      val dimFg = if (rawFlags and NativeTerminalEngine.FLAG_DIM != 0) withAlpha(fg, 0x80) else fg
      val explicitUl = ulColors?.get(column) ?: 0
      val color = if (linked) linkForeground else if (explicitUl != 0) explicitUl else dimFg

      if (style != NativeTerminalEngine.UNDERLINE_NONE) {
        if (ulStart >= 0 && (style != ulStyle || color != ulColor || column != ulEnd)) flushUnderline()
        if (ulStart < 0) {
          ulStart = column
          ulStyle = style
          ulColor = color
        }
        ulEnd = column + width
      } else if (ulStart >= 0) {
        flushUnderline()
      }

      if (line.hasOverline(column)) {
        if (olStart >= 0 && (dimFg != olColor || column != olEnd)) flushOverline()
        if (olStart < 0) {
          olStart = column
          olColor = dimFg
        }
        olEnd = column + width
      } else if (olStart >= 0) {
        flushOverline()
      }
    }
    flushUnderline()
    flushOverline()
  }

  private fun drawUnderlineSpan(
    canvas: Canvas,
    left: Float,
    right: Float,
    y: Float,
    cellBottom: Float,
    stroke: Float,
    style: Int,
    color: Int,
  ) {
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = stroke
    paint.strokeCap = Paint.Cap.BUTT
    paint.color = color
    when (style) {
      NativeTerminalEngine.UNDERLINE_DOUBLE -> {
        val gap = max(2f, density * 1.5f)
        canvas.drawLine(left, y - gap * 0.5f, right, y - gap * 0.5f, paint)
        canvas.drawLine(left, y + gap * 0.5f, right, y + gap * 0.5f, paint)
      }
      NativeTerminalEngine.UNDERLINE_CURLY -> {
        // A quad curve only reaches half way to its control point, so the
        // control sits at 2x the wanted peak. The wave centre is lifted when
        // needed so the lower crests stay inside the cell instead of being
        // painted over by the next row's background.
        val amp = max(1.5f, density * 1.3f)
        val halfWave = max(4f, density * 3f)
        val centerY = min(y, cellBottom - amp - stroke)
        underlinePath.rewind()
        underlinePath.moveTo(left, centerY)
        var x = left
        var dir = -1f
        while (x < right) {
          val nextX = min(x + halfWave, right)
          val midX = (x + nextX) * 0.5f
          underlinePath.quadTo(midX, centerY + 2f * amp * dir, nextX, centerY)
          x = nextX
          dir = -dir
        }
        paint.strokeCap = Paint.Cap.ROUND
        canvas.drawPath(underlinePath, paint)
        paint.strokeCap = Paint.Cap.BUTT
      }
      NativeTerminalEngine.UNDERLINE_DOTTED -> {
        // Dots at least as far apart as they are wide, so the line never
        // reads as a solid underline at phone densities.
        val dot = max(stroke, density * 1.2f)
        val step = max(dot * 2f, density * 3f)
        paint.style = Paint.Style.FILL
        var x = left
        while (x < right) {
          canvas.drawRect(x, y - dot * 0.5f, min(x + dot, right), y + dot * 0.5f, paint)
          x += step
        }
      }
      NativeTerminalEngine.UNDERLINE_DASHED -> {
        val dash = max(4f, density * 3.5f)
        val gap = max(2.5f, density * 2f)
        var x = left
        while (x < right) {
          canvas.drawLine(x, y, min(x + dash, right), y, paint)
          x += dash + gap
        }
      }
      else -> canvas.drawLine(left, y, right, y, paint)
    }
    paint.style = Paint.Style.FILL
  }

  private fun drawNativeText(canvas: Canvas, text: CharSequence, x: Float, baseline: Float, foreground: Int, flags: Int) {
    val bold = flags and NativeTerminalEngine.FLAG_BOLD != 0
    val italic = flags and NativeTerminalEngine.FLAG_ITALIC != 0
    paint.style = Paint.Style.FILL
    paint.color = if (flags and NativeTerminalEngine.FLAG_DIM != 0) withAlpha(foreground, 0x80) else foreground
    paint.typeface = typefaceFor(bold, italic)
    paint.isUnderlineText = flags and NativeTerminalEngine.FLAG_UNDERLINE != 0
    paint.isStrikeThruText = flags and NativeTerminalEngine.FLAG_STRIKETHROUGH != 0
    canvas.drawText(text, 0, text.length, x, baseline, paint)
  }

  private fun drawText(canvas: Canvas, text: String, x: Float, baseline: Float, style: TextStyle) {
    paint.style = Paint.Style.FILL
    paint.color = if (style.dim) withAlpha(style.foreground, 0x80) else style.foreground
    paint.typeface = typefaceFor(style.bold, style.italic)
    paint.isUnderlineText = style.underline
    paint.isStrikeThruText = style.strikethrough
    canvas.drawText(text, x, baseline, paint)
  }

  private fun typefaceFor(bold: Boolean, italic: Boolean): Typeface = when {
    bold && italic -> boldItalicTypeface
    bold -> boldTypeface
    italic -> italicTypeface
    else -> normalTypeface
  }

  /** Offset from a row's top to its text baseline; paint.textSize must be set. */
  private fun baselineOffset(rowHeight: Float): Float {
    val size = paint.textSize
    if (size != cachedBaselineFontSize || rowHeight != cachedBaselineRowHeight) {
      paint.typeface = normalTypeface
      paint.getFontMetrics(fontMetrics)
      cachedBaselineOffset = (rowHeight - fontMetrics.bottom + fontMetrics.top) / 2f - fontMetrics.top
      cachedBaselineFontSize = size
      cachedBaselineRowHeight = rowHeight
    }
    return cachedBaselineOffset
  }

  private fun readFrame(value: ReadableMap): Frame {
    val lines = ArrayList<Line>()
    val lineArray = value.getArray("lines")
    if (lineArray != null) {
      for (lineIndex in 0 until lineArray.size()) {
        val line = lineArray.getMap(lineIndex) ?: continue
        val cells = ArrayList<Cell>()
        val cellArray = line.getArray("cells")
        if (cellArray != null) {
          for (cellIndex in 0 until cellArray.size()) {
            val cell = cellArray.getMap(cellIndex) ?: continue
            val column = cell.getIntOrNull("column") ?: continue
            val width = (cell.getIntOrNull("width") ?: 1).coerceIn(1, 240)
            cells.add(Cell(
              text = cell.getStringOrNull("text") ?: " ",
              column = column.coerceIn(0, 240),
              width = width,
              foreground = parseColor(cell.getStringOrNull("foreground"), Color.parseColor("#F2F4F5")),
              background = parseColor(cell.getStringOrNull("background"), backgroundColor),
              bold = cell.getBooleanOrFalse("bold"),
              italic = cell.getBooleanOrFalse("italic"),
              dim = cell.getBooleanOrFalse("dim"),
              underline = cell.getBooleanOrFalse("underline"),
              strikethrough = cell.getBooleanOrFalse("strikethrough"),
              invisible = cell.getBooleanOrFalse("invisible"),
            ))
          }
        }
        lines.add(Line(cells))
      }
    }
    val cursor = value.getMap("cursor")
    return Frame(
      lines = lines,
      cursorRow = cursor?.getIntOrNull("row") ?: -1,
      cursorColumn = cursor?.getIntOrNull("column") ?: -1,
      cursorVisible = cursor?.getBooleanOrFalse("visible") ?: false,
    )
  }

  private fun bindNativeEngine() {
    nativeSubscription?.close()
    nativeSubscription = null
    val sessionId = nativeSessionId
    if (sessionId == null) {
      nativeEngine = null
      invalidate()
      return
    }
    // The PTY's size is owned by the session: binding must not resize the
    // engine to this view, which is shorter while the keyboard is open.
    val engine = NativeTerminalEngineRegistry.attach(sessionId, nativeRows, nativeColumns)
    nativeEngine = engine
    lastInputCount = engine.inputCount
    lastRequest = null
    nativeSubscription = engine.addListener { postInvalidateOnAnimation() }
    invalidate()
  }

  private fun parseColor(value: String?, fallback: Int): Int {
    if (value == null || value.length != 7 || value[0] != '#' || value.any { it != '#' && it.digitToIntOrNull(16) == null }) return fallback
    if (!parsedColorCache.containsKey(value) && parsedColorCache.size >= 4096) parsedColorCache.clear()
    return parsedColorCache.getOrPut(value) {
      try {
        Color.parseColor(value)
      } catch (_: IllegalArgumentException) {
        fallback
      }
    }
  }

  private fun withAlpha(color: Int, alpha: Int): Int = (color and 0x00FFFFFF) or ((alpha and 0xFF) shl 24)

  private fun ReadableMap.getIntOrNull(key: String): Int? = if (hasKey(key) && !isNull(key)) {
    when (getType(key)) {
      com.facebook.react.bridge.ReadableType.Number -> getDouble(key).toInt()
      else -> null
    }
  } else null

  private fun ReadableMap.getStringOrNull(key: String): String? = if (hasKey(key) && !isNull(key) && getType(key) == com.facebook.react.bridge.ReadableType.String) getString(key) else null

  private fun ReadableMap.getBooleanOrFalse(key: String): Boolean = hasKey(key) && !isNull(key) && getType(key) == com.facebook.react.bridge.ReadableType.Boolean && getBoolean(key)

  internal companion object {
    const val EVENT_FRAME_META = "topNativeFrameMeta"
    const val EVENT_LINK = "topTerminalLink"
    const val EVENT_TAP = "topTerminalTap"
    const val EVENT_SELECTION = "topTerminalSelection"
    const val EVENT_FONT_SCALE = "topTerminalFontScale"
    const val EVENT_SEARCH_STATE = "topTerminalSearchState"
    const val EVENT_TITLE = "topTerminalTitle"

    private const val NATIVE_CURSOR_HIDE_GRACE_MS = 120L
    private const val CURSOR_BLINK_MS = 530L
    private const val BELL_HAPTIC_COOLDOWN_MS = 150L
    private const val LOADING_SPIN_PERIOD_MS = 1200L
    private const val PROGRESS_INDETERMINATE_MS = 1400L
    private const val PROGRESS_BAR_HEIGHT_DP = 3f
    private const val PROGRESS_ERROR_COLOR = 0xFFFF5555.toInt()
    private const val PROGRESS_PAUSE_COLOR = 0xFFFFC800.toInt()
    private const val SEARCH_MATCH_FILL = 0x55FFC800
    private const val SEARCH_SELECTED_FILL = 0x80E4AE5F.toInt()
    private const val ZOOM_PILL_HOLD_MS = 900L
    private const val MIN_FONT_SIZE_DP = 8f
    private const val MAX_FONT_SIZE_DP = 22f
    private const val FONT_MEASURE_SAMPLE = "MMMMMMMMMMMMMMMMMMMM"
    private const val SYMBOLS_FONT_ASSET = "fonts/TerminalSymbols.ttf"
    private const val CURSOR_COLOR = 0x73F2F4F5
    /** Brand gold (#E4AE5F) at about 35% so the text stays readable. */
    private const val SELECTION_COLOR = 0x59E4AE5F
    private val SELECTION_BLEND = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SCREEN)
    private const val HANDLE_COLOR = 0xFFE4AE5F.toInt()
    private const val SCROLLBAR_COLOR = 0xFFF2F4F5.toInt()
    private const val JUMP_PILL_BG = 0xD914191B.toInt()
    private const val JUMP_PILL_BORDER = 0xFF30383B.toInt()
    private const val JUMP_PILL_RADIUS_DP = 20f
    private const val JUMP_PILL_MARGIN_DP = 14f
    private const val JUMP_PILL_THRESHOLD_ROWS = 2.0
    private const val HANDLE_RADIUS_DP = 10f
    private const val HANDLE_TOUCH_DP = 28f
    private const val SCROLLBAR_WIDTH_DP = 3f
    private const val SCROLLBAR_MIN_DP = 32f
    private const val SCROLLBAR_VISIBLE_MS = 900L
    private const val SCROLLBAR_FADE_MS = 300L
    /** Scrollback rows captured above the screen while following and untouched. */
    private const val FOLLOW_IDLE_ABOVE = 2
    private const val FOLLOW_EPSILON_ROWS = 0.01
    private const val AUTO_SCROLL_MIN_ROWS_PER_SEC = 10.0
    private const val AUTO_SCROLL_MAX_ROWS_PER_SEC = 36.0
    private const val WHEEL_ROWS_PER_TICK = 1.5f
    private const val MOUSE_WHEEL_SCROLL_ROWS = 3f
    private const val MAX_TICKS_PER_FRAME = 8
    private const val MENU_COPY = 1
    private const val MENU_SELECT_ALL = 2
    private const val MENU_OPEN = 3
    private const val MENU_SHARE = 4
    private const val MENU_PASTE = 5

    // libghostty input enums (mouse/event.h, key/event.h).
    private const val MOUSE_PRESS = 0
    private const val MOUSE_RELEASE = 1
    private const val MOUSE_LEFT = 1
    private const val MOUSE_RIGHT = 2
    private const val MOUSE_MIDDLE = 3
    private const val MOUSE_WHEEL_UP = 4
    private const val MOUSE_WHEEL_DOWN = 5
    private const val KEY_PRESS = 1
    private const val KEY_PAGE_DOWN = 73
    private const val KEY_PAGE_UP = 74
    private const val KEY_ARROW_DOWN = 75
    private const val KEY_ARROW_UP = 78

    private const val NATIVE_STYLE_FLAGS = NativeTerminalEngine.FLAG_BOLD or NativeTerminalEngine.FLAG_ITALIC or
      NativeTerminalEngine.FLAG_DIM or NativeTerminalEngine.FLAG_UNDERLINE or NativeTerminalEngine.FLAG_STRIKETHROUGH
    private const val NATIVE_TEXT_STYLE_FLAGS = NativeTerminalEngine.FLAG_BOLD or NativeTerminalEngine.FLAG_ITALIC or
      NativeTerminalEngine.FLAG_DIM or NativeTerminalEngine.FLAG_STRIKETHROUGH

    private data class TypefaceBundle(
      val normal: Typeface,
      val bold: Typeface,
      val italic: Typeface,
      val boldItalic: Typeface,
    )

    @Volatile private var sharedTypefaces: TypefaceBundle? = null
    private val typefaceLock = Any()

    /**
     * Loads and caches Fira Code + Noto Sans Symbols 2 once per process so
     * opening or switching desktop terminal windows does not reload TTF assets.
     */
    private fun cachedTypefaces(context: Context): TypefaceBundle {
      sharedTypefaces?.let { return it }
      return synchronized(typefaceLock) {
        sharedTypefaces?.let { return it }
        val appAssets = context.applicationContext.assets
        val normal = loadTypefaceFromAssets(appAssets, "fonts/FiraCode.ttf", Typeface.MONOSPACE, bold = false)
        val bold = loadTypefaceFromAssets(appAssets, "fonts/FiraCode_bold.ttf", normal, bold = true)
        val bundle = TypefaceBundle(
          normal = normal,
          bold = bold,
          italic = Typeface.create(normal, Typeface.ITALIC),
          boldItalic = Typeface.create(bold, Typeface.BOLD_ITALIC),
        )
        sharedTypefaces = bundle
        bundle
      }
    }

    private fun loadTypefaceFromAssets(
      assets: android.content.res.AssetManager,
      assetPath: String,
      fallback: Typeface,
      bold: Boolean,
    ): Typeface = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val primary = android.graphics.fonts.Font.Builder(assets, assetPath).build()
        val symbols = android.graphics.fonts.Font.Builder(assets, SYMBOLS_FONT_ASSET)
          .setWeight(if (bold) 700 else 400)
          .build()
        Typeface.CustomFallbackBuilder(android.graphics.fonts.FontFamily.Builder(primary).build())
          .addCustomFallback(android.graphics.fonts.FontFamily.Builder(symbols).build())
          .setSystemFallback("monospace")
          .build()
      } else {
        Typeface.createFromAsset(assets, assetPath)
      }
    } catch (_: Exception) {
      runCatching { Typeface.createFromAsset(assets, assetPath) }.getOrDefault(fallback)
    }
  }
}
