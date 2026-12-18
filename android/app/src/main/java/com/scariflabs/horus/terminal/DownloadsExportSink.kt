package com.scariflabs.horus.terminal

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.os.Process
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream

/**
 * Writes exported guest files or ZIP archives under the shared
 * Download/Horus/ directory. Android 10+ inserts through MediaStore and needs
 * no permission; Android 7-9 writes the public directory directly and needs
 * WRITE_EXTERNAL_STORAGE, which the JS caller requests first.
 */
class DownloadsExportSink(
  private val context: Context,
  folderName: String,
  private val rootDisplayPath: String = "${Environment.DIRECTORY_DOWNLOADS}/$HORUS_DIRECTORY/$folderName",
) : GuestFileBrowser.ExportSink {
  /** Shown to the user, e.g. "Download/Horus/project-20260928-143205". */
  val displayPath: String = rootDisplayPath

  private val legacyScanPaths = ArrayList<String>()

  override fun writeFile(relativePath: List<String>, source: InputStream) {
    val safe = relativePath.map(GuestFileBrowser::exportSafeName)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) writeMediaStore(safe, source) else writeLegacy(safe, source)
  }

  /**
   * Opens one output stream in Download/Horus/<fileName> (e.g. for a `.zip`
   * export), writes via [writer], and commits or cleans up on failure/cancel.
   */
  fun <T> writeSingleOutput(fileName: String, mimeType: String, writer: (OutputStream) -> T, shouldCommit: (T) -> Boolean): T {
    val safeName = GuestFileBrowser.exportSafeName(fileName)
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      writeSingleMediaStore(safeName, mimeType, writer, shouldCommit)
    } else {
      writeSingleLegacy(safeName, writer, shouldCommit)
    }
  }

  /** Lets the legacy media scanner index the new files so they show up over MTP. */
  fun finish() {
    if (legacyScanPaths.isEmpty()) return
    MediaScannerConnection.scanFile(context, legacyScanPaths.toTypedArray(), null, null)
  }

  private fun writeMediaStore(relativePath: List<String>, source: InputStream) {
    val resolver = context.contentResolver
    val name = relativePath.last()
    val directory = (listOf(displayPath) + relativePath.dropLast(1)).joinToString("/", postfix = "/")
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeTypeFor(name))
      put(MediaStore.MediaColumns.RELATIVE_PATH, directory)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
      ?: throw IOException("MediaStore refused $name")
    try {
      val output = resolver.openOutputStream(uri, "w") ?: throw IOException("no output stream")
      output.use { source.copyTo(it) }
      resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (error: Exception) {
      try {
        resolver.delete(uri, null, null)
      } catch (_: Exception) {
        // Best effort; a pending row is hidden and expires on its own.
      }
      throw error as? IOException ?: IOException(error)
    }
  }

  private fun <T> writeSingleMediaStore(
    fileName: String,
    mimeType: String,
    writer: (OutputStream) -> T,
    shouldCommit: (T) -> Boolean,
  ): T {
    val resolver = context.contentResolver
    val directory = "${Environment.DIRECTORY_DOWNLOADS}/$HORUS_DIRECTORY/"
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
      put(MediaStore.MediaColumns.RELATIVE_PATH, directory)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
      ?: throw IOException("MediaStore refused $fileName")
    try {
      val output = resolver.openOutputStream(uri, "w") ?: throw IOException("no output stream")
      val result = output.use(writer)
      if (shouldCommit(result)) {
        resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } else {
        runCatching { resolver.delete(uri, null, null) }
      }
      return result
    } catch (error: Exception) {
      runCatching { resolver.delete(uri, null, null) }
      throw error as? IOException ?: IOException(error)
    }
  }

  private fun writeLegacy(relativePath: List<String>, source: InputStream) {
    requireLegacyPermission()
    @Suppress("DEPRECATION")
    val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    val target = relativePath.fold(File(downloads, displayPath.substringAfter('/'))) { parent, part -> File(parent, part) }
    val parent = target.parentFile ?: throw IOException("no parent")
    if (!parent.isDirectory && !parent.mkdirs()) throw IOException("cannot create $parent")
    try {
      target.outputStream().use { source.copyTo(it) }
    } catch (error: IOException) {
      target.delete()
      throw error
    }
    legacyScanPaths += target.absolutePath
  }

  private fun <T> writeSingleLegacy(
    fileName: String,
    writer: (OutputStream) -> T,
    shouldCommit: (T) -> Boolean,
  ): T {
    requireLegacyPermission()
    @Suppress("DEPRECATION")
    val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
    val dir = File(downloads, HORUS_DIRECTORY)
    if (!dir.isDirectory && !dir.mkdirs()) throw IOException("cannot create $dir")
    val target = File(dir, fileName)
    try {
      val result = target.outputStream().use(writer)
      if (shouldCommit(result)) {
        legacyScanPaths += target.absolutePath
      } else {
        target.delete()
      }
      return result
    } catch (error: Exception) {
      target.delete()
      throw error as? IOException ?: IOException(error)
    }
  }

  private fun requireLegacyPermission() {
    val permission = context.checkPermission(
      Manifest.permission.WRITE_EXTERNAL_STORAGE,
      Process.myPid(),
      Process.myUid(),
    )
    if (permission != PackageManager.PERMISSION_GRANTED) throw SecurityException("storage permission denied")
  }

  /** Also true on Android 10+, where no permission is needed. */
  fun hasWriteAccess(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ||
    context.checkPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE, Process.myPid(), Process.myUid()) ==
    PackageManager.PERMISSION_GRANTED

  companion object {
    const val HORUS_DIRECTORY = "Horus"
    const val OCTET_STREAM = "application/octet-stream"
    const val ZIP_MIME = "application/zip"

    fun singleFile(context: Context, fileName: String): DownloadsExportSink =
      DownloadsExportSink(
        context = context,
        folderName = "",
        rootDisplayPath = "${Environment.DIRECTORY_DOWNLOADS}/$HORUS_DIRECTORY",
      )

    /**
     * MediaStore appends an extension that matches the MIME type, so an
     * extensionless file (Makefile, .env) must stay application/octet-stream.
     */
    fun mimeTypeFor(name: String): String {
      val extension = name.substringAfterLast('.', "").lowercase()
      if (extension.isEmpty() || name.startsWith('.') && name.indexOf('.', 1) < 0) return OCTET_STREAM
      return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: OCTET_STREAM
    }
  }
}
