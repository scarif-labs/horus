package com.scariflabs.horus.terminal

import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.common.MapBuilder

class TerminalCanvasViewManager : SimpleViewManager<TerminalCanvasView>() {
  override fun getName(): String = REACT_CLASS

  override fun createViewInstance(reactContext: ThemedReactContext): TerminalCanvasView = TerminalCanvasView(reactContext)

  @ReactProp(name = "frame")
  fun setFrame(view: TerminalCanvasView, frame: ReadableMap?) {
    view.setFrame(frame)
  }

  @ReactProp(name = "selectionClearRequest", defaultInt = 0)
  fun setSelectionClearRequest(view: TerminalCanvasView, value: Int) {
    view.setSelectionClearRequest(value)
  }

  @ReactProp(name = "sessionId")
  fun setSessionId(view: TerminalCanvasView, value: String?) {
    view.setNativeSessionId(value)
  }

  @ReactProp(name = "nativeRows", defaultInt = 24)
  fun setNativeRows(view: TerminalCanvasView, value: Int) {
    view.setNativeRows(value)
  }

  @ReactProp(name = "nativeColumns", defaultInt = 80)
  fun setNativeColumns(view: TerminalCanvasView, value: Int) {
    view.setNativeColumns(value)
  }

  @ReactProp(name = "loadingText")
  fun setLoadingText(view: TerminalCanvasView, value: String?) {
    view.setNativeLoadingText(value)
  }

  @ReactProp(name = "links")
  fun setLinks(view: TerminalCanvasView, links: ReadableArray?) {
    view.setLinks(links)
  }

  @ReactProp(name = "cellWidth", defaultFloat = 8f)
  fun setCellWidth(view: TerminalCanvasView, value: Float) {
    view.setCellWidth(value)
  }

  @ReactProp(name = "cellHeight", defaultFloat = 19f)
  fun setCellHeight(view: TerminalCanvasView, value: Float) {
    view.setCellHeight(value)
  }

  @ReactProp(name = "fontSize", defaultFloat = 13f)
  fun setFontSize(view: TerminalCanvasView, value: Float) {
    view.setFontSize(value)
  }

  @ReactProp(name = "running", defaultBoolean = false)
  fun setRunning(view: TerminalCanvasView, value: Boolean) {
    view.setRunning(value)
  }

  override fun receiveCommand(root: TerminalCanvasView, commandId: String, args: ReadableArray?) {
    when (commandId) {
      COMMAND_SEARCH_SET -> root.setSearchQuery(if (args != null && args.size() >= 1 && !args.isNull(0)) args.getString(0) else null)
      COMMAND_SEARCH_STEP -> if (args != null && args.size() >= 1) root.stepSearch(args.getBoolean(0))
      COMMAND_SEARCH_CLEAR -> root.setSearchQuery(null)
    }
  }

  override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
    MapBuilder.builder<String, Any>()
      .put(TerminalCanvasView.EVENT_FRAME_META, MapBuilder.of("registrationName", "onNativeFrameMeta"))
      .put(TerminalCanvasView.EVENT_LINK, MapBuilder.of("registrationName", "onTerminalLink"))
      .put(TerminalCanvasView.EVENT_TAP, MapBuilder.of("registrationName", "onTerminalTap"))
      .put(TerminalCanvasView.EVENT_SELECTION, MapBuilder.of("registrationName", "onTerminalSelection"))
      .put(TerminalCanvasView.EVENT_FONT_SCALE, MapBuilder.of("registrationName", "onTerminalFontScale"))
      .put(TerminalCanvasView.EVENT_SEARCH_STATE, MapBuilder.of("registrationName", "onTerminalSearchState"))
      .put(TerminalCanvasView.EVENT_TITLE, MapBuilder.of("registrationName", "onTerminalTitle"))
      .build()
      .toMutableMap()

  companion object {
    const val REACT_CLASS = "HorusTerminalCanvas"
    const val COMMAND_SEARCH_SET = "searchSet"
    const val COMMAND_SEARCH_STEP = "searchStep"
    const val COMMAND_SEARCH_CLEAR = "searchClear"
  }
}
