package com.scariflabs.horus.terminal

import android.text.Editable
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.Proxy

class TerminalInputViewTest {
  @Test
  fun `tab stays a single byte with all one-shot modifier combinations`() {
    for (ctrl in listOf(false, true)) for (alt in listOf(false, true)) {
      assertEquals("\t", applyTerminalInputModifiers("\t", ctrl, alt))
      assertEquals("\tx", applyOneShotTerminalModifiers("\tx", ctrl, alt))
    }
    assertEquals("\u001b", applyTerminalInputModifiers("\u001b", false, true))
  }

  @Test
  fun `native input maps control and alt modifiers`() {
    assertEquals("\u0018", applyTerminalInputModifiers("x", ctrlActive = true, altActive = false))
    assertEquals("\u001bm", applyTerminalInputModifiers("m", ctrlActive = false, altActive = true))
    assertEquals("\u001b\u0000", applyTerminalInputModifiers(" ", ctrlActive = true, altActive = true))
    assertEquals("\u007f", applyTerminalInputModifiers("?", ctrlActive = true, altActive = false))
  }

  @Test
  fun `one-shot modifiers apply to the first key of a commit only`() {
    assertEquals("\u0003", applyOneShotTerminalModifiers("c", ctrlActive = true, altActive = false))
    assertEquals("\u000cs", applyOneShotTerminalModifiers("ls", ctrlActive = true, altActive = false))
    assertEquals("\u000c\u0013", applyOneShotTerminalModifiers("ls", ctrlActive = true, altActive = false, ctrlLocked = true))
    assertEquals("\u001b\u000c\u001bs", applyOneShotTerminalModifiers("ls", ctrlActive = true, altActive = true, altLocked = true))
    assertEquals("\u001bb.", applyOneShotTerminalModifiers("b.", ctrlActive = false, altActive = true))
    assertEquals("🙂x", applyOneShotTerminalModifiers("🙂x", ctrlActive = true, altActive = false))
    assertEquals("ls", applyOneShotTerminalModifiers("ls", ctrlActive = false, altActive = false))
    assertEquals("", applyOneShotTerminalModifiers("", ctrlActive = true, altActive = true))
  }

  @Test
  fun `key bar CTRL plus v pastes instead of sending ^V`() {
    assertEquals("", ctrlPasteRemainder("v", ctrlActive = true, altActive = false))
    assertEquals("", ctrlPasteRemainder("V", ctrlActive = true, altActive = false))
    assertEquals("ery", ctrlPasteRemainder("very", ctrlActive = true, altActive = false))
    assertEquals(null, ctrlPasteRemainder("v", ctrlActive = false, altActive = false))
    assertEquals(null, ctrlPasteRemainder("v", ctrlActive = true, altActive = true))
    assertEquals(null, ctrlPasteRemainder("c", ctrlActive = true, altActive = false))
    assertEquals(null, ctrlPasteRemainder("", ctrlActive = true, altActive = false))
  }

  @Test
  fun `keyboard deletes past the editor start go to the terminal`() {
    // Empty editor after an arrow, Tab, or Return: Gboard's backspace edits nothing.
    assertEquals(1, terminalDeletesPastEditorStart(cursor = 0, before = 1))
    assertEquals(1, terminalDeletesPastEditorStart(cursor = -1, before = 1))
    // Deletes inside the editor reach the shell through the line watcher instead.
    assertEquals(0, terminalDeletesPastEditorStart(cursor = 3, before = 1))
    assertEquals(0, terminalDeletesPastEditorStart(cursor = 3, before = 3))
    assertEquals(2, terminalDeletesPastEditorStart(cursor = 3, before = 5))
    assertEquals(0, terminalDeletesPastEditorStart(cursor = 0, before = 0))
  }

  @Test
  fun `native input leaves ordinary text unchanged without modifiers`() {
    assertEquals("model", applyTerminalInputModifiers("model", ctrlActive = false, altActive = false))
    assertEquals("é🙂", applyTerminalInputModifiers("é🙂", ctrlActive = true, altActive = false))
  }

  @Test
  fun `hardware enter sends one return across key down and key up`() {
    assertEquals(true, editorReturnAction(EditorInfo.IME_ACTION_SEND, KeyEvent.KEYCODE_ENTER, KeyEvent.ACTION_DOWN))
    assertEquals(false, editorReturnAction(EditorInfo.IME_NULL, KeyEvent.KEYCODE_ENTER, KeyEvent.ACTION_UP))
  }

  @Test
  fun `ime send without a key event sends once and other actions pass through`() {
    assertEquals(true, editorReturnAction(EditorInfo.IME_ACTION_SEND, null, null))
    assertNull(editorReturnAction(EditorInfo.IME_ACTION_NEXT, null, null))
  }

  @Test
  fun `line edits send only what changed`() {
    assertEquals(TerminalLineEdit(0, "git"), terminalLineEdit("", "git"))
    // A swiped word after an auto-space.
    assertEquals(TerminalLineEdit(0, " status"), terminalLineEdit("git", "git status"))
    // A tapped suggestion replaces the composing word.
    assertEquals(TerminalLineEdit(3, "ull"), terminalLineEdit("git pish", "git pull"))
    assertEquals(TerminalLineEdit(1, ""), terminalLineEdit("ls", "l"))
    assertEquals(TerminalLineEdit(0, ""), terminalLineEdit("ls", "ls"))
  }

  @Test
  fun `line edits count deleted code points, not chars`() {
    assertEquals(TerminalLineEdit(1, ""), terminalLineEdit("a🙂", "a"))
    // Same high surrogate, different emoji: the shared prefix stops before it.
    assertEquals(TerminalLineEdit(1, "😀"), terminalLineEdit("🙂", "😀"))
  }

  @Test
  fun `long lines are trimmed from the front without splitting a surrogate pair`() {
    assertEquals(0, terminalLineTrimStart("short", max = 8, keep = 4))
    assertEquals(6, terminalLineTrimStart("0123456789", max = 8, keep = 4))
    val emoji = "123456🙂9"
    assertEquals(8, terminalLineTrimStart(emoji, max = 8, keep = 2))
  }

  @Test
  fun `clearing committed text empties the same buffer instead of replacing it`() {
    val buffer = StringBuilder("ls")
    val calls = mutableListOf<String>()
    val editable = recordingEditable(buffer, calls)

    assertTrue(clearTerminalEditable(editable))
    assertEquals("", buffer.toString())
    assertEquals(listOf("length", "clear"), calls)

    calls.clear()
    assertFalse(clearTerminalEditable(editable))
    assertEquals(listOf("length"), calls)
  }

  private fun recordingEditable(buffer: StringBuilder, calls: MutableList<String>): Editable =
    Proxy.newProxyInstance(Editable::class.java.classLoader, arrayOf(Editable::class.java)) { _, method, _ ->
      calls += method.name
      when (method.name) {
        "length" -> buffer.length
        "clear" -> buffer.setLength(0)
        else -> throw UnsupportedOperationException(method.name)
      }
    } as Editable
}
