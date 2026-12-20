package com.scariflabs.horus.terminal

import android.graphics.Color
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.graphics.Rect
import android.os.Build
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.View
import android.view.KeyEvent
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.inputmethod.InputMethodManager
import android.content.Context
import android.widget.EditText
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.events.Event
import java.nio.charset.StandardCharsets

internal fun applyTerminalInputModifiers(value: String, ctrlActive: Boolean, altActive: Boolean): String {
  if (!ctrlActive && !altActive) return value
  val output = StringBuilder(value.length + if (altActive) value.length else 0)
  value.codePoints().forEach { codePoint ->
    val modified = if (ctrlActive) controlCodePoint(codePoint) else codePoint
    // ESC + TAB is not a recognized terminal key sequence (e.g. gh survey).
    if (altActive && codePoint != 0x09 && codePoint != 0x1b) output.appendCodePoint(0x1b)
    output.appendCodePoint(modified)
  }
  return output.toString()
}

/**
 * CTRL and ALT are one-shot, like Termux: they modify the first key of the
 * next commit only. A latched CTRL turned the next command into control codes,
 * and its ^S froze the terminal with no visible way out.
 */
internal fun applyOneShotTerminalModifiers(value: String, ctrlActive: Boolean, altActive: Boolean, ctrlLocked: Boolean = false, altLocked: Boolean = false): String {
  if ((!ctrlActive && !altActive) || value.isEmpty()) return value
  val firstEnd = value.offsetByCodePoints(0, 1)
  return applyTerminalInputModifiers(value.substring(0, firstEnd), ctrlActive, altActive) +
    applyTerminalInputModifiers(value.substring(firstEnd), ctrlLocked, altLocked)
}

/**
 * CTRL + v from the key bar pastes, as on every other phone app, instead of
 * sending ^V. Returns the rest of the commit to send after the paste, or null
 * when the commit is not a paste.
 */
internal fun ctrlPasteRemainder(value: String, ctrlActive: Boolean, altActive: Boolean): String? {
  if (!ctrlActive || altActive || value.isEmpty()) return null
  if (value[0] != 'v' && value[0] != 'V') return null
  return value.substring(1)
}

private class ModifiersConsumedEvent(surfaceId: Int, viewTag: Int) : Event<ModifiersConsumedEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = EVENT_NAME

  override fun getEventData(): WritableMap = Arguments.createMap()

  companion object {
    const val EVENT_NAME = "topModifiersConsumed"
  }
}

private class SearchRequestedEvent(surfaceId: Int, viewTag: Int) : Event<SearchRequestedEvent>(surfaceId, viewTag) {
  override fun getEventName(): String = EVENT_NAME

  override fun getEventData(): WritableMap = Arguments.createMap()

  companion object {
    const val EVENT_NAME = "topSearchRequested"
  }
}

private fun controlCodePoint(codePoint: Int): Int = when {
  codePoint == '?'.code -> 0x7f
  codePoint == ' '.code -> 0
  codePoint == '\t'.code -> '\t'.code
  codePoint in 0x40..0x5f || codePoint in 0x60..0x7e -> codePoint and 0x1f
  else -> codePoint
}

/**
 * Decides one editor action: null leaves it unhandled; otherwise it is
 * consumed and true means send a carriage return. A hardware Enter reaches
 * the listener on key down (as IME_ACTION_SEND) and again on key up, so only
 * the down event sends; an IME send without a key event sends once.
 */
internal fun editorReturnAction(actionId: Int, keyCode: Int?, keyAction: Int?): Boolean? = when {
  keyCode == KeyEvent.KEYCODE_ENTER -> keyAction == KeyEvent.ACTION_DOWN
  actionId == EditorInfo.IME_ACTION_SEND -> true
  else -> null
}

/**
 * How many of a keyboard's [before] deletes reach past the start of the
 * editor, where [cursor] units of text sit before the cursor. Those deletes
 * change nothing in the editor, so they must go to the terminal as DELs.
 */
internal fun terminalDeletesPastEditorStart(cursor: Int, before: Int): Int =
  (before - cursor.coerceAtLeast(0)).coerceAtLeast(0)

/** Bytes that bring the terminal line from [sent] to the editor's text. */
internal data class TerminalLineEdit(val deletes: Int, val insert: String)

/**
 * One DEL per code point after the longest shared prefix, then the editor's
 * new tail. A keyboard edit anywhere in the line (a swiped word, a tapped
 * suggestion, a correction) therefore reaches the shell as backspaces and
 * retyped text, which is right while the shell cursor is at the line end.
 */
internal fun terminalLineEdit(sent: String, current: String): TerminalLineEdit {
  var prefix = 0
  while (prefix < sent.length && prefix < current.length) {
    val codePoint = sent.codePointAt(prefix)
    if (codePoint != current.codePointAt(prefix)) break
    prefix += Character.charCount(codePoint)
  }
  return TerminalLineEdit(sent.codePointCount(prefix, sent.length), current.substring(prefix))
}

/**
 * Where to cut the front of a long line so [keep] chars stay, or 0 to leave it.
 * The cut never splits a surrogate pair.
 */
internal fun terminalLineTrimStart(line: CharSequence, max: Int, keep: Int): Int {
  if (line.length <= max) return 0
  val start = line.length - keep
  return if (Character.isLowSurrogate(line[start])) start + 1 else start
}

/**
 * Empties the editor buffer in place. TextView.setText swaps the buffer and
 * restarts the IME connection, so doing that after every committed key makes
 * the keyboard's next commit land on a stale session and get dropped.
 */
internal fun clearTerminalEditable(editable: Editable): Boolean {
  if (editable.isEmpty()) return false
  editable.clear()
  return true
}

/**
 * Keyboard-only terminal input. Text is committed straight to the native PTY
 * writer so a busy React Native output path cannot delay individual keys.
 *
 * The editor keeps the line typed since the last Return, and every change is
 * mirrored to the shell with [terminalLineEdit]. Keyboards need that text:
 * swipe typing, suggestions, and auto-spacing between swiped words all read
 * the words before the cursor. Composing text is sent as it changes, so a
 * swiped word shows up at once and a tapped suggestion replaces it.
 */
class TerminalInputView(context: ThemedReactContext) : EditText(context), ReactPointerEventsView {
  private var sessionId: String? = null
  private var terminalEnabled = false
  private var wantsAutoFocus = false
  private var ctrlActive = false
  private var altActive = false
  private var ctrlLocked = false
  private var altLocked = false
  private var lastKeyboardShowRequest = 0
  private var lastKeyboardHideRequest = 0
  private var lastLineResetRequest = 0
  private var suppressChanges = false
  /** The editor text the shell has received since the line was last reset. */
  private var sentLine = ""

  private val watcher = object : TextWatcher {
    override fun beforeTextChanged(text: CharSequence?, start: Int, count: Int, after: Int) = Unit

    override fun onTextChanged(text: CharSequence?, start: Int, before: Int, count: Int) = Unit

    override fun afterTextChanged(editable: Editable?) {
      if (suppressChanges || !terminalEnabled || editable == null) return
      syncLine(editable)
    }
  }

  init {
    setBackgroundColor(Color.TRANSPARENT)
    setTextColor(Color.TRANSPARENT)
    setHintTextColor(Color.TRANSPARENT)
    setCursorVisible(false)
    setSingleLine(true)
    maxLines = 1
    filters = arrayOf(InputFilter.LengthFilter(MAX_INPUT_CHARS))
    // Plain single-line text, so keyboards offer swipe typing and
    // suggestions. Without TYPE_TEXT_FLAG_AUTO_CORRECT a single-line field
    // gets no autocorrect, and without the CAP flags no auto-capitals, so
    // typed commands arrive as typed. The password variations are avoided:
    // they turn swipe typing off and make Gboard show a "Passwords" chip.
    // Autofill and keyboard learning stay off, so typed commands never reach
    // a password manager or the dictionary.
    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_NORMAL
    imeOptions = EditorInfo.IME_ACTION_SEND or
      EditorInfo.IME_FLAG_NO_EXTRACT_UI or
      EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
    }
    showSoftInputOnFocus = true
    addTextChangedListener(watcher)
    setOnEditorActionListener { _, actionId, event ->
      val sendReturn = editorReturnAction(actionId, event?.keyCode, event?.action)
      if (sendReturn == null) return@setOnEditorActionListener false
      if (sendReturn && terminalEnabled) write("\r")
      clearSilently()
      true
    }
    setOnKeyListener { _, keyCode, event ->
      if (terminalEnabled && keyCode == KeyEvent.KEYCODE_DEL && event.action == KeyEvent.ACTION_DOWN && text.isNullOrEmpty()) {
        write("\u007f")
        true
      } else false
    }
  }

  fun setTerminalSessionId(value: String?) {
    val next = value?.takeIf(String::isNotEmpty)
    if (sessionId == next) return
    sessionId = next
    clearSilently()
    requestAutoFocusIfReady()
  }

  fun setTerminalEnabled(value: Boolean) {
    terminalEnabled = value
    isEnabled = value
    isFocusableInTouchMode = value
    if (!value) clearSilently()
    requestAutoFocusIfReady()
  }

  fun setTerminalAutoFocus(value: Boolean) {
    wantsAutoFocus = value
    requestAutoFocusIfReady()
  }

  fun setCtrlActive(value: Boolean) {
    ctrlActive = value
  }

  fun setAltActive(value: Boolean) {
    altActive = value
  }

  fun setCtrlLocked(value: Boolean) { ctrlLocked = value }

  fun setAltLocked(value: Boolean) { altLocked = value }

  fun setKeyboardShowRequest(value: Int) {
    if (value == lastKeyboardShowRequest) return
    lastKeyboardShowRequest = value
    requestKeyboardShow()
  }

  fun setKeyboardHideRequest(value: Int) {
    if (value == lastKeyboardHideRequest) return
    lastKeyboardHideRequest = value
    requestKeyboardHide()
  }

  /** Forgets the typed line after keys the editor did not see, such as Tab or arrows. */
  fun setLineResetRequest(value: Int) {
    if (value == lastLineResetRequest) return
    lastLineResetRequest = value
    clearSilently()
  }

  /**
   * Keyboards such as Gboard delete through the input connection instead of
   * sending a DEL key, even when the editor is empty. That edit changes
   * nothing, so the watcher never fires and the backspace was lost: after an
   * arrow, Tab, or Return it could not erase anything in the shell or a prompt.
   */
  override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
    val connection = super.onCreateInputConnection(outAttrs) ?: return null
    return object : InputConnectionWrapper(connection, true) {
      override fun deleteSurroundingText(beforeLength: Int, afterLength: Int): Boolean {
        val past = terminalDeletesPastEditorStart(selectionStart, beforeLength)
        val handled = super.deleteSurroundingText(beforeLength, afterLength)
        if (past > 0 && terminalEnabled) write("\u007f".repeat(past))
        return handled
      }

      override fun deleteSurroundingTextInCodePoints(beforeLength: Int, afterLength: Int): Boolean {
        val cursor = text?.let { Character.codePointCount(it, 0, selectionStart.coerceIn(0, it.length)) } ?: 0
        val past = terminalDeletesPastEditorStart(cursor, beforeLength)
        val handled = super.deleteSurroundingTextInCodePoints(beforeLength, afterLength)
        if (past > 0 && terminalEnabled) write("\u007f".repeat(past))
        return handled
      }
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    requestAutoFocusIfReady()
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    val action = if (event.repeatCount > 0) TerminalHardwareKeys.ACTION_REPEAT else TerminalHardwareKeys.ACTION_PRESS
    return sendHardwareKey(event, action) || super.onKeyDown(keyCode, event)
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean =
    sendHardwareKey(event, TerminalHardwareKeys.ACTION_RELEASE) || super.onKeyUp(keyCode, event)

  /**
   * Keys from a physical keyboard skip the editor and go through the
   * terminal's key encoder, so arrows, Esc, F-keys, Ctrl/Alt combinations
   * and Shift+Enter reach the app the way it asked for them. Ctrl+V and
   * Ctrl+Shift+V paste. The on-screen keyboard keeps the editor path for
   * swipe typing and suggestions.
   */
  private fun sendHardwareKey(event: KeyEvent, action: Int): Boolean {
    if (!terminalEnabled || !isHardwareKey(event)) return false
    val id = sessionId ?: return false
    val pressed = action != TerminalHardwareKeys.ACTION_RELEASE
    if (event.keyCode == KeyEvent.KEYCODE_V && (event.isCtrlPressed || ctrlActive) && !event.isAltPressed && !altActive) {
      if (pressed) {
        pasteClipboard(id)
        if (!event.isCtrlPressed) releaseModifiers()
      }
      return true
    }
    if (event.keyCode == KeyEvent.KEYCODE_F && event.isCtrlPressed && event.isShiftPressed) {
      if (pressed) emitSearchRequested()
      return true
    }
    if (event.keyCode == KeyEvent.KEYCODE_C && event.isCtrlPressed && event.isShiftPressed) {
      val engine = NativeTerminalEngineRegistry.get(id)
      val selected = engine?.selectionText()
      if (!selected.isNullOrEmpty()) {
        if (pressed) {
          copyClipboard(selected)
          engine.clearSelection()
        }
        return true
      }
    }
    if ((event.keyCode == KeyEvent.KEYCODE_PAGE_UP || event.keyCode == KeyEvent.KEYCODE_PAGE_DOWN) &&
      event.isShiftPressed && !event.isCtrlPressed && !event.isAltPressed
    ) {
      if (pressed) {
        NativeTerminalEngineRegistry.get(id)
          ?.requestHalfPageScroll(if (event.keyCode == KeyEvent.KEYCODE_PAGE_UP) -1 else 1)
      }
      return true
    }
    val typedMeta = event.metaState and (KeyEvent.META_CTRL_MASK or KeyEvent.META_ALT_MASK or KeyEvent.META_META_MASK).inv()
    val key = TerminalHardwareKeys.key(event.keyCode, event.metaState, event.getUnicodeChar(typedMeta), event.getUnicodeChar(0)) ?: return false
    val engine = NativeTerminalEngineRegistry.get(id) ?: return false
    // The key bar's one-shot CTRL/ALT apply to the next physical key too.
    var mods = key.mods
    if (pressed && ctrlActive) mods = mods or TerminalHardwareKeys.MOD_CTRL
    if (pressed && altActive) mods = mods or TerminalHardwareKeys.MOD_ALT
    val bytes = engine.withNativeHandle { h ->
      TerminalPtyJni.nativeEngineEncodeKeyEvent(h, key.key, mods, key.consumedMods, key.unshifted, action, key.text)
    }
    if (pressed) {
      if (mods != key.mods) releaseModifiers()
      // The shell's line no longer matches what the editor last sent.
      clearSilently()
    }
    if (bytes != null && bytes.isNotEmpty()) NativeTerminalEngineRegistry.writeInput(id, bytes, userInput = pressed)
    return true
  }

  private fun isHardwareKey(event: KeyEvent): Boolean =
    event.deviceId != KeyCharacterMap.VIRTUAL_KEYBOARD &&
      event.flags and KeyEvent.FLAG_SOFT_KEYBOARD == 0 &&
      event.isFromSource(InputDevice.SOURCE_KEYBOARD)

  private fun emitSearchRequested() {
    if (id == NO_ID) return
    val reactContext = context as? ThemedReactContext ?: return
    UIManagerHelper.getEventDispatcher(reactContext)?.dispatchEvent(
      SearchRequestedEvent(UIManagerHelper.getSurfaceId(this), id),
    )
  }

  private fun copyClipboard(text: String) {
    runCatching {
      val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager ?: return
      clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Terminal", text))
    }
  }

  /**
   * Encodes an on-screen toolbar key (arrows, Esc, Tab, Return) through
   * libghostty's key encoder so DECCKM application cursor keys and the Kitty
   * keyboard protocol work identically to a physical keyboard.
   */
  fun sendEncodedToolbarKey(keyName: String, ctrl: Boolean, alt: Boolean) {
    if (!terminalEnabled) return
    val id = sessionId ?: return
    val keyCode = when (keyName) {
      "up" -> KeyEvent.KEYCODE_DPAD_UP
      "down" -> KeyEvent.KEYCODE_DPAD_DOWN
      "left" -> KeyEvent.KEYCODE_DPAD_LEFT
      "right" -> KeyEvent.KEYCODE_DPAD_RIGHT
      "esc" -> KeyEvent.KEYCODE_ESCAPE
      "tab" -> KeyEvent.KEYCODE_TAB
      "enter" -> KeyEvent.KEYCODE_ENTER
      else -> return
    }
    val ghosttyKey = TerminalHardwareKeys.ghosttyKey(keyCode)
    var mods = 0
    if (ctrl) mods = mods or TerminalHardwareKeys.MOD_CTRL
    if (alt) mods = mods or TerminalHardwareKeys.MOD_ALT
    val engine = NativeTerminalEngineRegistry.get(id)
    val bytes = engine?.withNativeHandle { h ->
      TerminalPtyJni.nativeEngineEncodeKeyEvent(h, ghosttyKey, mods, 0, 0, TerminalHardwareKeys.ACTION_PRESS, null)
    } ?: fallbackToolbarKeyBytes(keyName, ctrl, alt)
    clearSilently()
    if (bytes != null && bytes.isNotEmpty()) {
      NativeTerminalEngineRegistry.writeInput(id, bytes, userInput = true)
    }
  }

  private fun fallbackToolbarKeyBytes(keyName: String, ctrl: Boolean, alt: Boolean): ByteArray? {
    val modifier = (if (ctrl) 4 else 0) + (if (alt) 2 else 0)
    val seq = when (keyName) {
      "up" -> if (modifier == 0) "\u001b[A" else "\u001b[1;${modifier + 1}A"
      "down" -> if (modifier == 0) "\u001b[B" else "\u001b[1;${modifier + 1}B"
      "right" -> if (modifier == 0) "\u001b[C" else "\u001b[1;${modifier + 1}C"
      "left" -> if (modifier == 0) "\u001b[D" else "\u001b[1;${modifier + 1}D"
      "esc" -> "\u001b"
      "tab" -> "\t"
      "enter" -> if (alt) "\u001b\r" else "\r"
      else -> return null
    }
    return seq.toByteArray(StandardCharsets.UTF_8)
  }

  private fun pasteClipboard(id: String) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager ?: return
    val text = runCatching { clipboard.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString() }.getOrNull()
    if (text.isNullOrEmpty()) return
    val engine = NativeTerminalEngineRegistry.get(id) ?: return
    val bytes = engine.withNativeHandle { h -> TerminalPtyJni.nativeEngineEncodePaste(h, text) } ?: return
    if (bytes.isNotEmpty()) NativeTerminalEngineRegistry.writeInput(id, bytes)
  }

  // The editor is invisible and only ever focused from code (a tap on the
  // terminal calls focus()). React Native picks touch targets itself and
  // ignores the JS pointerEvents prop on a custom native view, so declare it
  // here; otherwise this strip near the bottom of the screen swallows taps
  // meant for buttons drawn over it.
  override val pointerEvents: PointerEvents = PointerEvents.NONE

  // Android's own touch dispatch ignores that, and this strip sits over the
  // bottom of the terminal: pass every touch through to the canvas below, so
  // a tap there neither opens the keyboard nor misses the terminal.
  @android.annotation.SuppressLint("ClickableViewAccessibility")
  override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean = false

  override fun onFocusChanged(focused: Boolean, direction: Int, previouslyFocusedRect: Rect?) {
    super.onFocusChanged(focused, direction, previouslyFocusedRect)
    if (!focused || !wantsAutoFocus || !terminalEnabled || sessionId == null) return
    // Keyboard.dismiss() can leave the native editor focused. The next focus
    // request therefore needs to explicitly ask Android to show the IME.
    post {
      if (isAttachedToWindow && isFocused && terminalEnabled && sessionId != null) {
        (context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)
          ?.showSoftInput(this, InputMethodManager.SHOW_IMPLICIT)
      }
    }
  }

  private fun requestAutoFocusIfReady() {
    if (!wantsAutoFocus || !terminalEnabled || sessionId == null) return
    requestKeyboardShow()
  }

  private fun requestKeyboardShow() {
    if (!terminalEnabled || sessionId == null) return
    post {
      if (!isAttachedToWindow || !terminalEnabled || sessionId == null) return@post
      requestFocus()
      // An explicit request: the IME ignores implicit ones once the user has
      // hidden it with Back, so a tap on the terminal would not bring it back.
      (context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)
          ?.showSoftInput(this, 0)
    }
  }

  private fun requestKeyboardHide() {
    post {
      if (!isAttachedToWindow) return@post
      (context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)
        ?.hideSoftInputFromWindow(windowToken, InputMethodManager.HIDE_NOT_ALWAYS)
    }
  }

  private fun syncLine(editable: Editable) {
    val edit = terminalLineEdit(sentLine, editable.toString())
    sentLine = editable.toString()
    val pasteRest = ctrlPasteRemainder(edit.insert, ctrlActive, altActive)
    if (pasteRest != null) {
      write("\u007f".repeat(edit.deletes))
      sessionId?.let(::pasteClipboard)
      write(applyTerminalInputModifiers(pasteRest, ctrlLocked, altLocked))
      releaseModifiers()
      clearSilently()
      return
    }
    val modified = edit.insert.isNotEmpty() && (ctrlActive || altActive)
    val insert = if (modified) applyOneShotTerminalModifiers(edit.insert, ctrlActive, altActive, ctrlLocked, altLocked) else edit.insert
    write("\u007f".repeat(edit.deletes) + insert)
    if (modified) {
      releaseModifiers()
      // The shell got a control key instead of the typed text, so the line
      // in the editor no longer matches it.
      clearSilently()
    } else {
      trimLine(editable)
    }
  }

  /** Drops the front of a long line; keyboards only read the last few words. */
  private fun trimLine(editable: Editable) {
    if (hasComposingText(editable)) return
    val start = terminalLineTrimStart(editable, MAX_LINE_CHARS, KEPT_LINE_CHARS)
    if (start == 0) return
    suppressChanges = true
    editable.delete(0, start)
    suppressChanges = false
    sentLine = editable.toString()
  }

  private fun write(value: String) {
    val id = sessionId ?: return
    if (value.isEmpty()) return
    NativeTerminalEngineRegistry.writeInput(id, value.toByteArray(StandardCharsets.UTF_8))
  }

  /** Clears CTRL/ALT here at once and tells React Native to clear its buttons. */
  private fun releaseModifiers() {
    if (!ctrlLocked) ctrlActive = false
    if (!altLocked) altActive = false
    if (id == NO_ID) return
    val reactContext = context as? ThemedReactContext ?: return
    UIManagerHelper.getEventDispatcher(reactContext)?.dispatchEvent(
      ModifiersConsumedEvent(UIManagerHelper.getSurfaceId(this), id),
    )
  }

  private fun clearSilently() {
    sentLine = ""
    val editable = text ?: return
    suppressChanges = true
    if (clearTerminalEditable(editable)) setSelection(0)
    suppressChanges = false
  }

  private fun hasComposingText(value: Editable): Boolean {
    val start = android.view.inputmethod.BaseInputConnection.getComposingSpanStart(value)
    val end = android.view.inputmethod.BaseInputConnection.getComposingSpanEnd(value)
    return start >= 0 && end > start
  }

  private companion object {
    const val MAX_INPUT_CHARS = 4096
    const val MAX_LINE_CHARS = 512
    const val KEPT_LINE_CHARS = 64
  }
}
