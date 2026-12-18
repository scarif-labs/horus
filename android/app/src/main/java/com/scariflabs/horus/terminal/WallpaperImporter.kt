package com.scariflabs.horus.terminal

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Turns a photo the user picked into the home screen wallpaper: centre-cropped
 * to the screen's shape, scaled to the same 720 px wide budget as the theme
 * artwork (see wallpapers.ts), plus a tiny pre-blurred copy for the lock
 * screen. Each import gets a fresh name so React Native's image cache never
 * shows the previous photo, and older imports are deleted.
 */
class WallpaperImporter(private val directory: File) {

  data class Imported(val wallpaper: File, val blur: File)

  fun current(id: String?): Imported? {
    if (id == null || !ID_PATTERN.matches(id)) return null
    val imported = Imported(File(directory, "custom-$id.webp"), File(directory, "custom-$id-blur.webp"))
    return if (imported.wallpaper.isFile && imported.blur.isFile) imported else null
  }

  /** Decodes [uri], writes both files, and returns the new id. Screen size is in pixels, either orientation. */
  fun import(resolver: ContentResolver, uri: Uri, screenWidth: Int, screenHeight: Int): String {
    val shortSide = minOf(screenWidth, screenHeight).coerceAtLeast(1)
    val longSide = maxOf(screenWidth, screenHeight).coerceAtLeast(1)
    val targetWidth = WALLPAPER_WIDTH
    val targetHeight = (WALLPAPER_WIDTH.toDouble() * longSide / shortSide).roundToInt()
    val source = decode(resolver, uri, targetWidth, targetHeight)
    val wallpaper = try {
      coverCrop(source, targetWidth, targetHeight)
    } finally {
      source.recycle()
    }
    val blurHeight = (BLUR_WIDTH.toDouble() * targetHeight / targetWidth).roundToInt().coerceAtLeast(1)
    // Two bilinear steps through a much smaller bitmap read as a soft blur when stretched back up.
    val tiny = Bitmap.createScaledBitmap(wallpaper, BLUR_STEP_WIDTH, (blurHeight * BLUR_STEP_WIDTH / BLUR_WIDTH).coerceAtLeast(1), true)
    val blur = Bitmap.createScaledBitmap(tiny, BLUR_WIDTH, blurHeight, true)
    tiny.recycle()

    directory.mkdirs()
    val id = System.currentTimeMillis().toString()
    val imported = Imported(File(directory, "custom-$id.webp"), File(directory, "custom-$id-blur.webp"))
    try {
      write(wallpaper, imported.wallpaper)
      write(blur, imported.blur)
    } catch (error: Exception) {
      imported.wallpaper.delete()
      imported.blur.delete()
      throw error
    } finally {
      wallpaper.recycle()
      blur.recycle()
    }
    directory.listFiles()?.forEach { file ->
      if (file != imported.wallpaper && file != imported.blur) file.delete()
    }
    return id
  }

  /** Decodes at the smallest power-of-two size that still covers the target, upright. */
  private fun decode(resolver: ContentResolver, uri: Uri, targetWidth: Int, targetHeight: Int): Bitmap {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        decoder.setTargetSampleSize(sampleSize(info.size.width, info.size.height, targetWidth, targetHeight))
      }
    }
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IllegalArgumentException("not an image")
    val rotation = resolver.openInputStream(uri).use { stream ->
      if (stream == null) 0 else when (ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90
        ExifInterface.ORIENTATION_ROTATE_180 -> 180
        ExifInterface.ORIENTATION_ROTATE_270 -> 270
        else -> 0
      }
    }
    val (uprightWidth, uprightHeight) = if (rotation % 180 == 0) bounds.outWidth to bounds.outHeight else bounds.outHeight to bounds.outWidth
    val options = BitmapFactory.Options().apply { inSampleSize = sampleSize(uprightWidth, uprightHeight, targetWidth, targetHeight) }
    val decoded = resolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, options) }
      ?: throw IllegalArgumentException("not an image")
    if (rotation == 0) return decoded
    val rotated = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(rotation.toFloat()) }, true)
    if (rotated !== decoded) decoded.recycle()
    return rotated
  }

  private fun coverCrop(source: Bitmap, targetWidth: Int, targetHeight: Int): Bitmap {
    val scale = max(targetWidth.toDouble() / source.width, targetHeight.toDouble() / source.height)
    val cropWidth = (targetWidth / scale).roundToInt().coerceIn(1, source.width)
    val cropHeight = (targetHeight / scale).roundToInt().coerceIn(1, source.height)
    val cropped = Bitmap.createBitmap(source, (source.width - cropWidth) / 2, (source.height - cropHeight) / 2, cropWidth, cropHeight)
    val scaled = Bitmap.createScaledBitmap(cropped, targetWidth, targetHeight, true)
    if (cropped !== source && cropped !== scaled) cropped.recycle()
    return scaled
  }

  private fun write(bitmap: Bitmap, file: File) {
    val partial = File(file.parentFile, "${file.name}.partial")
    partial.outputStream().use { out ->
      @Suppress("DEPRECATION")
      val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Bitmap.CompressFormat.WEBP_LOSSY else Bitmap.CompressFormat.WEBP
      if (!bitmap.compress(format, WEBP_QUALITY, out)) throw IllegalStateException("encode failed")
    }
    if (!partial.renameTo(file)) {
      partial.delete()
      throw IllegalStateException("rename failed")
    }
  }

  companion object {
    private const val WALLPAPER_WIDTH = 720
    private const val BLUR_WIDTH = 90
    private const val BLUR_STEP_WIDTH = 24
    private const val WEBP_QUALITY = 88
    private val ID_PATTERN = Regex("[0-9]{1,20}")

    internal fun sampleSize(width: Int, height: Int, targetWidth: Int, targetHeight: Int): Int {
      var sample = 1
      while (width / (sample * 2) >= targetWidth && height / (sample * 2) >= targetHeight) sample *= 2
      return sample
    }
  }
}
