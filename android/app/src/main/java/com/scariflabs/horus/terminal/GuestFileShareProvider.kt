package com.scariflabs.horus.terminal

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap

/**
 * Read-only ContentProvider that hands out short-lived, unguessable `content://`
 * URIs for individual guest files the user explicitly chose to share from the
 * file explorer. Kept `exported="false"` with `grantUriPermissions="true"` so
 * only target apps granted a one-shot Intent flag can open the granted URI.
 */
class GuestFileShareProvider : ContentProvider() {

  override fun onCreate(): Boolean = true

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? {
    val grant = resolveGrant(uri) ?: return null
    val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    val cursor = MatrixCursor(cols, 1)
    val row = Array<Any?>(cols.size) { index ->
      when (cols[index]) {
        OpenableColumns.DISPLAY_NAME -> grant.displayName
        OpenableColumns.SIZE -> grant.file.length()
        else -> null
      }
    }
    cursor.addRow(row)
    return cursor
  }

  override fun getType(uri: Uri): String? = resolveGrant(uri)?.mimeType

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    if (mode != "r") throw SecurityException("shared guest files are read-only")
    val grant = resolveGrant(uri) ?: throw FileNotFoundException("share grant not found or expired")
    if (!grant.file.isFile) throw FileNotFoundException("shared file no longer exists")
    return ParcelFileDescriptor.open(grant.file, ParcelFileDescriptor.MODE_READ_ONLY)
  }

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

  companion object {
    private const val GRANT_TTL_MS = 15 * 60 * 1000L
    private const val MAX_ACTIVE_GRANTS = 32
    private val random = SecureRandom()
    private val grants = ConcurrentHashMap<String, ShareGrant>()

    private data class ShareGrant(
      val file: File,
      val displayName: String,
      val mimeType: String,
      val expiresAtMs: Long,
    )

    fun grantUri(context: Context, file: File, displayName: String): Pair<Uri, String> {
      pruneExpired()
      while (grants.size >= MAX_ACTIVE_GRANTS) {
        val oldest = grants.entries.minByOrNull { it.value.expiresAtMs }?.key ?: break
        grants.remove(oldest)
      }
      val bytes = ByteArray(18)
      random.nextBytes(bytes)
      val token = bytes.joinToString("") { "%02x".format(it) }
      val mimeType = DownloadsExportSink.mimeTypeFor(displayName)
      grants[token] = ShareGrant(
        file = file,
        displayName = displayName,
        mimeType = mimeType,
        expiresAtMs = SystemClock.elapsedRealtime() + GRANT_TTL_MS,
      )
      val authority = "${context.packageName}.fileshare"
      val uri = Uri.Builder()
        .scheme("content")
        .authority(authority)
        .appendPath(token)
        .appendPath(displayName)
        .build()
      return uri to mimeType
    }

    private fun resolveGrant(uri: Uri): ShareGrant? {
      val token = uri.pathSegments.firstOrNull() ?: return null
      val grant = grants[token] ?: return null
      if (SystemClock.elapsedRealtime() > grant.expiresAtMs) {
        grants.remove(token)
        return null
      }
      return grant
    }

    private fun pruneExpired() {
      val now = SystemClock.elapsedRealtime()
      grants.entries.removeIf { now > it.value.expiresAtMs }
    }
  }
}
