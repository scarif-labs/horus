package com.scariflabs.horus.terminal

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.util.concurrent.TimeUnit
import java.util.zip.ZipInputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class GuestFileBrowserTest {
  @get:Rule
  val temp = TemporaryFolder()

  private lateinit var home: File
  private lateinit var workspace: File
  private lateinit var browser: GuestFileBrowser

  @Before
  fun setUp() {
    home = temp.newFolder("home")
    workspace = temp.newFolder("workspaces", "default")
    browser = GuestFileBrowser(homeRoot = home, workspaceRoot = workspace)
  }

  @Test
  fun listsKindsAndRegularFileSizesUnderEachRoot() {
    File(workspace, "notes.txt").writeText("hello")
    File(workspace, ".env").writeText("A=1\n")
    File(workspace, "src").mkdir()
    File(workspace, "src/main.ts").writeText("x")
    Files.createSymbolicLink(File(workspace, "link").toPath(), File(workspace, "notes.txt").toPath())
    Files.createSymbolicLink(File(workspace, "dir-link").toPath(), File(workspace, "src").toPath())
    File(home, "only-in-home").writeText("")

    val listing = browser.list("workspace", emptyList()) as GuestFileBrowser.ListOutcome.Success
    assertFalse(listing.truncated)
    assertEquals(0, listing.hiddenInvalidNameCount)
    assertEquals(
      listOf(
        entry(".env", GuestFileBrowser.EntryKind.FILE, 4),
        entry("dir-link", GuestFileBrowser.EntryKind.SYMLINK, 0),
        entry("link", GuestFileBrowser.EntryKind.SYMLINK, 0),
        entry("notes.txt", GuestFileBrowser.EntryKind.FILE, 5),
        entry("src", GuestFileBrowser.EntryKind.DIRECTORY, 0),
      ),
      listing.entries.map { entry(it.name, it.kind, it.sizeBytes) }.sortedBy { it.name },
    )
    // Directories sort first by default and symlink targets are surfaced.
    assertEquals("src", listing.entries.first().name)
    assertTrue(listing.entries.first { it.name == "link" }.symlinkTarget?.endsWith("notes.txt") == true)

    val nested = browser.list("workspace", listOf("src")) as GuestFileBrowser.ListOutcome.Success
    assertEquals(listOf(entry("main.ts", GuestFileBrowser.EntryKind.FILE, 1)), nested.entries.map { entry(it.name, it.kind, it.sizeBytes) })

    val homeListing = browser.list("home", emptyList()) as GuestFileBrowser.ListOutcome.Success
    assertEquals(listOf(entry("only-in-home", GuestFileBrowser.EntryKind.FILE, 0)), homeListing.entries.map { entry(it.name, it.kind, it.sizeBytes) })
  }

  @Test
  fun capsListingAtTheLimitAndReportsTruncation() {
    repeat(GuestFileBrowser.LIST_LIMIT) { index -> File(workspace, "entry-$index").writeText("") }
    val exact = browser.list("workspace", emptyList()) as GuestFileBrowser.ListOutcome.Success
    assertEquals(GuestFileBrowser.LIST_LIMIT, exact.entries.size)
    assertFalse(exact.truncated)

    File(workspace, "one-more").writeText("")
    val capped = browser.list("workspace", emptyList()) as GuestFileBrowser.ListOutcome.Success
    assertEquals(GuestFileBrowser.LIST_LIMIT, capped.entries.size)
    assertTrue(capped.truncated)
    assertEquals(capped.entries.size, capped.entries.map { it.name }.toSet().size)
  }

  @Test
  fun symlinkPathComponentsAreInvalidAndNeverFollowed() {
    val outside = temp.newFolder("outside")
    File(outside, "secret.txt").writeText("secret")
    Files.createSymbolicLink(File(workspace, "escape").toPath(), outside.toPath())
    Files.createSymbolicLink(File(workspace, "secret-link").toPath(), File(outside, "secret.txt").toPath())

    assertEquals(GuestFileBrowser.ListOutcome.Failure("invalid_path"), browser.list("workspace", listOf("escape")))
    assertEquals(
      GuestFileBrowser.ReadTextOutcome.Failure("invalid_path"),
      browser.readTextChunk("workspace", listOf("escape", "secret.txt")),
    )
    assertEquals(
      GuestFileBrowser.ReadTextOutcome.Failure("invalid_path"),
      browser.readTextChunk("workspace", listOf("secret-link")),
    )
  }

  @Test
  fun symlinkedOrMissingRootIsNotFound() {
    val real = temp.newFolder("real-root")
    File(real, "a.txt").writeText("a")
    val linkedRoot = File(temp.root, "linked-root")
    Files.createSymbolicLink(linkedRoot.toPath(), real.toPath())
    val linked = GuestFileBrowser(homeRoot = linkedRoot, workspaceRoot = File(temp.root, "missing"))

    assertEquals(GuestFileBrowser.ListOutcome.Failure("not_found"), linked.list("home", emptyList()))
    assertEquals(GuestFileBrowser.ReadTextOutcome.Failure("not_found"), linked.readTextChunk("home", listOf("a.txt")))
    assertEquals(GuestFileBrowser.ListOutcome.Failure("not_found"), linked.list("workspace", emptyList()))
    assertEquals(GuestFileBrowser.ReadTextOutcome.Failure("not_found"), linked.readTextChunk("workspace", listOf("a.txt")))
  }

  @Test
  fun missingAndNonDirectoryComponentsAreNotFound() {
    File(workspace, "file.txt").writeText("x")
    File(workspace, "dir").mkdir()

    assertEquals(GuestFileBrowser.ListOutcome.Failure("not_found"), browser.list("workspace", listOf("nope")))
    assertEquals(GuestFileBrowser.ListOutcome.Failure("not_found"), browser.list("workspace", listOf("file.txt")))
    assertEquals(GuestFileBrowser.ReadTextOutcome.Failure("not_found"), browser.readTextChunk("workspace", listOf("nope")))
    assertEquals(GuestFileBrowser.ReadTextOutcome.Failure("not_found"), browser.readTextChunk("workspace", listOf("file.txt", "x")))
    assertEquals(GuestFileBrowser.ReadTextOutcome.Failure("not_found"), browser.readTextChunk("workspace", listOf("dir")))
  }

  @Test
  fun rejectsInvalidRootsAndPathComponents() {
    val invalid = listOf(
      listOf(".."),
      listOf("."),
      listOf(""),
      listOf("a/b"),
      listOf("/"),
      listOf("nul\u0000byte"),
      listOf("bad\uD800surrogate"),
      listOf("x".repeat(256)),
      List(17) { "a" },
      List(16) { "y".repeat(200) },
    )
    invalid.forEach { path ->
      assertEquals(path.toString(), GuestFileBrowser.ListOutcome.Failure("invalid_path"), browser.list("workspace", path))
      assertEquals(path.toString(), GuestFileBrowser.ReadTextOutcome.Failure("invalid_path"), browser.readTextChunk("workspace", path))
    }
    assertEquals(GuestFileBrowser.ReadTextOutcome.Failure("invalid_path"), browser.readTextChunk("workspace", emptyList()))
    assertEquals(GuestFileBrowser.ListOutcome.Failure("invalid_path"), browser.list("rootfs", emptyList()))
    assertTrue(GuestFileBrowser.isValidPath(listOf("x".repeat(255), "λ", "it's")))
    assertTrue(GuestFileBrowser.isValidPath(List(16) { "🌙" }))
  }

  @Test
  fun readsUtf8FilesInBoundedChunksAndRejectsBinaryBytes() {
    val text = "hello 🌙\n"
    val bytes = text.toByteArray(Charsets.UTF_8)
    File(home, "notes.md").writeBytes(bytes)
    val read = browser.readTextChunk("home", listOf("notes.md")) as GuestFileBrowser.ReadTextOutcome.Success
    assertEquals(text, read.text)
    assertEquals(bytes.size.toLong(), read.sizeBytes)
    assertFalse(read.hasMore)

    File(home, "empty").writeBytes(ByteArray(0))
    val empty = browser.readTextChunk("home", listOf("empty")) as GuestFileBrowser.ReadTextOutcome.Success
    assertEquals("", empty.text)
    assertEquals(0L, empty.sizeBytes)
    assertFalse(empty.hasMore)

    File(home, "big").writeBytes(ByteArray(GuestFileBrowser.PREVIEW_LIMIT_BYTES + 10) { 'a'.code.toByte() })
    val firstChunk = browser.readTextChunk("home", listOf("big")) as GuestFileBrowser.ReadTextOutcome.Success
    assertEquals(GuestFileBrowser.PREVIEW_LIMIT_BYTES, firstChunk.text.length)
    assertTrue(firstChunk.hasMore)
    assertEquals(GuestFileBrowser.PREVIEW_LIMIT_BYTES.toLong(), firstChunk.nextOffset)

    File(workspace, "blob.bin").writeBytes(byteArrayOf(0x66, 0xff.toByte(), 0x00, 0x0a))
    assertEquals(
      GuestFileBrowser.ReadTextOutcome.Failure("binary_or_invalid_text"),
      browser.readTextChunk("workspace", listOf("blob.bin")),
    )
  }

  @Test
  fun unreadableFileIsCommandFailed() {
    val file = File(workspace, "locked.txt")
    file.writeText("x")
    assumeTrue(file.setReadable(false, false) && !file.canRead())
    try {
      assertEquals(
        GuestFileBrowser.ReadTextOutcome.Failure("command_failed"),
        browser.readTextChunk("workspace", listOf("locked.txt")),
      )
    } finally {
      file.setReadable(true, false)
    }
  }

  @Test
  fun hidesNonUtf8EntryNamesButCountsThemTowardTheCap() {
    // Some host filesystems (APFS) refuse non-UTF-8 names; skip there.
    val created = try {
      val process = ProcessBuilder("sh", "-c", "touch \"\$(printf 'bad\\377name')\"")
        .directory(workspace)
        .redirectErrorStream(true)
        .start()
      process.waitFor(10, TimeUnit.SECONDS) && process.exitValue() == 0
    } catch (_: Exception) {
      false
    }
    assumeTrue(created && workspace.list()?.size == 1)
    File(workspace, "good.txt").writeText("ok")

    val listing = browser.list("workspace", emptyList()) as GuestFileBrowser.ListOutcome.Success
    assertEquals(listOf(entry("good.txt", GuestFileBrowser.EntryKind.FILE, 2)), listing.entries.map { entry(it.name, it.kind, it.sizeBytes) })
    assertEquals(1, listing.hiddenInvalidNameCount)

    repeat(GuestFileBrowser.LIST_LIMIT) { index -> File(workspace, "more-$index").writeText("") }
    val capped = browser.list("workspace", emptyList()) as GuestFileBrowser.ListOutcome.Success
    assertTrue(capped.truncated)
    assertEquals(GuestFileBrowser.LIST_LIMIT, capped.entries.size + capped.hiddenInvalidNameCount)
  }

  @Test
  fun exportsZipRecursivelySkippingLinksAndDefaultJunkAndSupportsCancellation() {
    File(workspace, "project/src/deep").mkdirs()
    File(workspace, "project/README.md").writeText("hi")
    File(workspace, "project/.env").writeText("A=1\n")
    File(workspace, "project/src/deep/main.ts").writeText("x")
    File(workspace, "project/node_modules/a").mkdirs()
    File(workspace, "project/node_modules/a/dep.js").writeText("dep")
    File(workspace, "project/.git").mkdirs()
    File(workspace, "project/.git/HEAD").writeText("ref")
    File(workspace, "project/empty").mkdir()
    File(home, "secret").writeText("outside")
    Files.createSymbolicLink(File(workspace, "project/escape").toPath(), File(home, "secret").toPath())
    Files.createSymbolicLink(File(workspace, "project/dir-link").toPath(), home.toPath())

    val out = ByteArrayOutputStream()
    val outcome = browser.exportZip("workspace", listOf("project"), out) as GuestFileBrowser.ExportOutcome.Success
    assertEquals(3, outcome.fileCount)
    assertEquals(7L, outcome.byteCount)
    assertEquals(4, outcome.skippedCount) // 2 symlinks + node_modules + .git

    val zipEntries = sortedMapOf<String, String>()
    ZipInputStream(ByteArrayInputStream(out.toByteArray())).use { zis ->
      while (true) {
        val next = zis.nextEntry ?: break
        zipEntries[next.name] = zis.readBytes().toString(Charsets.UTF_8)
      }
    }
    assertEquals(mapOf(".env" to "A=1\n", "README.md" to "hi", "src/deep/main.ts" to "x"), zipEntries)

    val cancelled = browser.exportZip("workspace", listOf("project"), ByteArrayOutputStream(), isCancelled = { true })
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("cancelled"), cancelled)
  }

  @Test
  fun exportZipRejectsBadPathsSymlinkedFoldersAndOversizedTrees() {
    Files.createSymbolicLink(File(workspace, "linked").toPath(), home.toPath())
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("invalid_path"), browser.exportZip("workspace", listOf(".."), ByteArrayOutputStream()))
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("invalid_path"), browser.exportZip("workspace", listOf("linked"), ByteArrayOutputStream()))
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("not_found"), browser.exportZip("workspace", listOf("missing"), ByteArrayOutputStream()))
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("invalid_path"), browser.exportZip("elsewhere", emptyList(), ByteArrayOutputStream()))

    repeat(GuestFileBrowser.EXPORT_MAX_FILES + 1) { index -> File(home, "f$index").createNewFile() }
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("too_large"), browser.exportZip("home", emptyList(), ByteArrayOutputStream()))
  }

  @Test
  fun exportSingleFileWritesContentAndReportsSinkErrors() {
    File(workspace, "a.txt").writeText("hello")
    val written = mutableMapOf<String, String>()
    val ok = browser.exportSingleFile("workspace", listOf("a.txt")) { relative, source ->
      written[relative.joinToString("/")] = source.readBytes().toString(Charsets.UTF_8)
    }
    assertEquals(GuestFileBrowser.ExportOutcome.Success(fileCount = 1, byteCount = 5, skippedCount = 0), ok)
    assertEquals(mapOf("a.txt" to "hello"), written)

    val failed = browser.exportSingleFile("workspace", listOf("a.txt")) { _, _ ->
      throw java.io.IOException("disk full")
    }
    assertEquals(GuestFileBrowser.ExportOutcome.Failure("command_failed"), failed)
  }

  @Test
  fun namesExportFoldersSafelyForSharedStorage() {
    assertEquals("project-20260928-143205", GuestFileBrowser.exportFolderName("workspace", listOf("a", "project"), "20260928-143205"))
    assertEquals("home-1", GuestFileBrowser.exportFolderName("home", emptyList(), "1"))
    assertEquals("a_b_c_", GuestFileBrowser.exportSafeName("a:b?c*"))
    assertEquals(".env", GuestFileBrowser.exportSafeName(".env"))
    assertEquals("_", GuestFileBrowser.exportSafeName("..."))
  }

  @Test
  fun paginatesUtf8TextChunksCleanlyAcrossEmojiBoundaries() {
    val content = "a".repeat(6) + "🌙" + "tail"
    File(workspace, "emoji.txt").writeText(content)
    // 8 bytes cuts right in the middle of the 4-byte 🌙 emoji (starts at byte 6).
    val first = browser.readTextChunk("workspace", listOf("emoji.txt"), offset = 0L, maxBytes = 8) as GuestFileBrowser.ReadTextOutcome.Success
    assertEquals("aaaaaa", first.text)
    assertEquals(6L, first.nextOffset)
    assertTrue(first.hasMore)

    val second = browser.readTextChunk("workspace", listOf("emoji.txt"), offset = first.nextOffset, maxBytes = 64) as GuestFileBrowser.ReadTextOutcome.Success
    assertEquals("🌙tail", second.text)
    assertFalse(second.hasMore)
  }

  @Test
  fun createsRenamesImportsAndSafelyDeletesWithoutFollowingSymlinks() {
    assertTrue(browser.createDirectory("workspace", emptyList(), "docs") is GuestFileBrowser.MutationOutcome.Success)
    assertEquals(
      GuestFileBrowser.MutationOutcome.Failure("already_exists"),
      browser.createDirectory("workspace", emptyList(), "docs"),
    )
    File(workspace, "docs/a.txt").writeText("v1")

    assertTrue(browser.renameEntry("workspace", listOf("docs", "a.txt"), "b.txt") is GuestFileBrowser.MutationOutcome.Success)
    assertFalse(File(workspace, "docs/a.txt").exists())
    assertEquals("v1", File(workspace, "docs/b.txt").readText())

    // Import auto-disambiguates collisions and enforces size limit.
    val imported1 = browser.importStream("workspace", listOf("docs"), "b.txt", ByteArrayInputStream("new".toByteArray())) as GuestFileBrowser.MutationOutcome.Success
    assertEquals("b (1).txt", imported1.name)
    assertEquals(
      GuestFileBrowser.MutationOutcome.Failure("too_large"),
      browser.importStream("workspace", listOf("docs"), "huge.bin", ByteArrayInputStream(ByteArray(16)), maxBytes = 8L),
    )

    // Deleting a directory containing a symlink must NEVER touch the symlink target outside the root.
    val outside = temp.newFolder("outside-delete")
    val victim = File(outside, "keep.txt").apply { writeText("safe") }
    Files.createSymbolicLink(File(workspace, "docs/escape-link").toPath(), outside.toPath())
    assertTrue(browser.deleteEntry("workspace", listOf("docs")) is GuestFileBrowser.MutationOutcome.Success)
    assertFalse(File(workspace, "docs").exists())
    assertTrue(victim.exists())
    assertEquals("safe", victim.readText())
  }

  private fun entry(name: String, kind: GuestFileBrowser.EntryKind, size: Long) =
    GuestFileBrowser.Entry(name, kind, size)
}
