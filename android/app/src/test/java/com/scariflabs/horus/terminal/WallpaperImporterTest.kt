package com.scariflabs.horus.terminal

import org.junit.Assert.assertEquals
import org.junit.Test

class WallpaperImporterTest {
  @Test
  fun samplesDownOnlyWhileTheImageStillCoversTheWallpaper() {
    // A 48 MP portrait photo for a 720×1600 wallpaper: /4 is 1500×2000, /8 would be 1000 tall, short of 1600.
    assertEquals(4, WallpaperImporter.sampleSize(6000, 8000, 720, 1600))
    assertEquals(2, WallpaperImporter.sampleSize(3000, 4000, 720, 1600))
    // A landscape photo is limited by its height: 4000×3000 halved is 1500 tall, already short.
    assertEquals(1, WallpaperImporter.sampleSize(4000, 3000, 720, 1600))
    // Smaller than the wallpaper: decode at full size.
    assertEquals(1, WallpaperImporter.sampleSize(600, 800, 720, 1600))
  }
}
