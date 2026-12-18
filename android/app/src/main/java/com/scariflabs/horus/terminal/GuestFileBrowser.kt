package com.scariflabs.horus.terminal

import java.io.BufferedOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets
import java.nio.file.DirectoryStream
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.nio.file.attribute.BasicFileAttributes
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Reads and manages the guest's home and workspace directly from app-private
 * storage for the file explorer, instead of starting a PRoot shell per query.
 *
 * Every lookup uses lstat semantics. A symlinked root is not_found, a
 * symlinked path component is invalid_path, and nothing ever follows a link
 * out of the selected root. Pure java.nio over two host directories so JVM
 * tests can exercise it with temporary folders.
 */
class GuestFileBrowser(
  private val homeRoot: File,
  private val workspaceRoot: File,
) {
  enum class EntryKind(val wireName: String) {
    DIRECTORY("directory"),
    FILE("file"),
    SYMLINK("symlink"),
    OTHER("other"),
  }

  data class Entry(
    val name: String,
    val kind: EntryKind,
    val sizeBytes: Long,
    val lastModifiedMs: Long = 0L,
    val symlinkTarget: String? = null,
  )

  data class ExportProgress(
    val phase: String,
    val scannedFiles: Int,
    val copiedFiles: Int,
    val totalFiles: Int,
    val copiedBytes: Long,
    val totalBytes: Long,
  )

  sealed interface ListOutcome {
    data class Success(
      val entries: List<Entry>,
      val truncated: Boolean,
      val hiddenInvalidNameCount: Int,
      val totalCount: Int = entries.size,
    ) : ListOutcome

    data class Failure(val errorCode: String) : ListOutcome
  }

  sealed interface ReadTextOutcome {
    data class Success(
      val text: String,
      val sizeBytes: Long,
      val offset: Long,
      val nextOffset: Long,
      val hasMore: Boolean,
    ) : ReadTextOutcome

    data class Failure(val errorCode: String) : ReadTextOutcome
  }

  sealed interface ResolvedFileOutcome {
    data class Success(val file: File, val name: String, val sizeBytes: Long) : ResolvedFileOutcome
    data class Failure(val errorCode: String) : ResolvedFileOutcome
  }

  sealed interface MutationOutcome {
    data class Success(val name: String? = null, val byteCount: Long = 0L) : MutationOutcome
    data class Failure(val errorCode: String) : MutationOutcome
  }

  /** Receives each exported regular file; directories are implied by [relativePath]. */
  fun interface ExportSink {
    /** [relativePath] is the folder components below the export, then the file name. */
    fun writeFile(relativePath: List<String>, source: InputStream)
  }

  sealed interface ExportOutcome {
    data class Success(val fileCount: Int, val byteCount: Long, val skippedCount: Int) : ExportOutcome
    data class Failure(val errorCode: String) : ExportOutcome
  }

  private class ExportFile(val relativePath: List<String>, val path: Path, val sizeBytes: Long)

  private sealed interface Resolved {
    data class Found(val root: Path, val target: Path) : Resolved
    data class Failure(val errorCode: String) : Resolved
  }

  fun list(
    root: String,
    path: List<String>,
  ): ListOutcome {
    if (!isValidPath(path)) return ListOutcome.Failure(INVALID_PATH)
    val rootDir = rootFor(root) ?: return ListOutcome.Failure(INVALID_PATH)
    val directory = when (val resolved = resolveDirectory(rootDir, path)) {
      is Resolved.Failure -> return ListOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved.target
    }
    val collected = ArrayList<Entry>()
    var hidden = 0
    var scanned = 0
    var overflowedScan = false
    val stream: DirectoryStream<Path> = try {
      Files.newDirectoryStream(directory)
    } catch (_: IOException) {
      return ListOutcome.Success(emptyList(), truncated = false, hiddenInvalidNameCount = 0, totalCount = 0)
    } catch (_: SecurityException) {
      return ListOutcome.Success(emptyList(), truncated = false, hiddenInvalidNameCount = 0, totalCount = 0)
    }
    try {
      val iterator = stream.iterator()
      while (true) {
        val entryPath = try {
          if (!iterator.hasNext()) break
          iterator.next()
        } catch (_: RuntimeException) {
          // DirectoryIteratorException or a concurrent close: stop like find.
          break
        }
        if (scanned >= LIST_SCAN_LIMIT) {
          overflowedScan = true
          break
        }
        scanned += 1
        val name = decodedName(directory, entryPath)
        if (name == null) {
          if (hidden < LIST_LIMIT) hidden += 1
          continue
        }
        collected += entryFor(name, entryPath)
      }
    } finally {
      try {
        stream.close()
      } catch (_: IOException) {
        // Nothing useful to report; the listing is already complete.
      }
    }

    val totalCount = scanned
    val truncated = overflowedScan || scanned > LIST_LIMIT
    collected.sortWith { left, right ->
      val leftIsDir = left.kind == EntryKind.DIRECTORY
      val rightIsDir = right.kind == EntryKind.DIRECTORY
      if (leftIsDir != rightIsDir) {
        if (leftIsDir) -1 else 1
      } else {
        left.name.compareTo(right.name, ignoreCase = true)
          .let { if (it != 0) it else left.name.compareTo(right.name) }
      }
    }
    val maxReturned = (LIST_LIMIT - hidden).coerceAtLeast(0)
    val resultEntries = if (collected.size > maxReturned) collected.subList(0, maxReturned) else collected
    return ListOutcome.Success(
      entries = ArrayList(resultEntries),
      truncated = truncated,
      hiddenInvalidNameCount = hidden,
      totalCount = totalCount,
    )
  }

  /**
   * Reads a paginated UTF-8 text chunk directly in Kotlin so large files can
   * be previewed incrementally without Base64-encoding and decoding in JS.
   */
  fun readTextChunk(
    root: String,
    path: List<String>,
    offset: Long = 0L,
    maxBytes: Int = PREVIEW_LIMIT_BYTES,
  ): ReadTextOutcome {
    if (path.isEmpty() || !isValidPath(path) || offset < 0L) return ReadTextOutcome.Failure(INVALID_PATH)
    val boundedMax = maxBytes.coerceIn(1, PREVIEW_LIMIT_BYTES)
    val rootDir = rootFor(root) ?: return ReadTextOutcome.Failure(INVALID_PATH)
    val parent = when (val resolved = resolveDirectory(rootDir, path.dropLast(1))) {
      is Resolved.Failure -> return ReadTextOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved
    }
    val file = parent.target.resolve(path.last())
    val attributes = lstat(file) ?: return ReadTextOutcome.Failure(NOT_FOUND)
    if (attributes.isSymbolicLink) return ReadTextOutcome.Failure(INVALID_PATH)
    if (!attributes.isRegularFile) return ReadTextOutcome.Failure(NOT_FOUND)
    if (!staysUnderRoot(parent.root, file)) return ReadTextOutcome.Failure(INVALID_PATH)
    if (!Files.isReadable(file)) return ReadTextOutcome.Failure(COMMAND_FAILED)
    val size = attributes.size()
    if (size < 0L) return ReadTextOutcome.Failure(COMMAND_FAILED)
    if (offset > size) return ReadTextOutcome.Failure(INVALID_PATH)
    if (offset == size) {
      return ReadTextOutcome.Success(text = "", sizeBytes = size, offset = offset, nextOffset = size, hasMore = false)
    }

    val raw = try {
      readRange(file, offset, boundedMax)
    } catch (_: IOException) {
      return ReadTextOutcome.Failure(COMMAND_FAILED)
    } catch (_: SecurityException) {
      return ReadTextOutcome.Failure(COMMAND_FAILED)
    }

    val reachedEnd = offset + raw.size >= size
    val usableLength = if (reachedEnd) raw.size else trimTrailingIncompleteUtf8(raw)
    val decoded = decodeStrictText(raw, usableLength) ?: return ReadTextOutcome.Failure(BINARY_OR_INVALID_TEXT)
    val nextOffset = offset + usableLength
    return ReadTextOutcome.Success(
      text = decoded,
      sizeBytes = size,
      offset = offset,
      nextOffset = nextOffset,
      hasMore = nextOffset < size,
    )
  }

  /**
   * Validates that [root]/[path] points to a readable regular file confined
   * under its root (never following symlinks), returning the host [File] for
   * zero-copy image preview, single-file export, or share intents.
   */
  fun resolveRegularFile(
    root: String,
    path: List<String>,
    maxBytes: Long = Long.MAX_VALUE,
  ): ResolvedFileOutcome {
    if (path.isEmpty() || !isValidPath(path)) return ResolvedFileOutcome.Failure(INVALID_PATH)
    val rootDir = rootFor(root) ?: return ResolvedFileOutcome.Failure(INVALID_PATH)
    val parent = when (val resolved = resolveDirectory(rootDir, path.dropLast(1))) {
      is Resolved.Failure -> return ResolvedFileOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved
    }
    val file = parent.target.resolve(path.last())
    val attributes = lstat(file) ?: return ResolvedFileOutcome.Failure(NOT_FOUND)
    if (attributes.isSymbolicLink) return ResolvedFileOutcome.Failure(INVALID_PATH)
    if (!attributes.isRegularFile) return ResolvedFileOutcome.Failure(NOT_FOUND)
    if (!staysUnderRoot(parent.root, file)) return ResolvedFileOutcome.Failure(INVALID_PATH)
    if (!Files.isReadable(file)) return ResolvedFileOutcome.Failure(COMMAND_FAILED)
    val size = attributes.size()
    if (size < 0L) return ResolvedFileOutcome.Failure(COMMAND_FAILED)
    if (size > maxBytes) return ResolvedFileOutcome.Failure(TOO_LARGE)
    return ResolvedFileOutcome.Success(file.toFile(), path.last(), size)
  }

  fun createDirectory(root: String, parentPath: List<String>, name: String): MutationOutcome {
    if (!isValidPath(parentPath) || !isValidEntryName(name) || !isValidPath(parentPath + name)) {
      return MutationOutcome.Failure(INVALID_PATH)
    }
    val rootDir = rootFor(root) ?: return MutationOutcome.Failure(INVALID_PATH)
    val parent = when (val resolved = resolveDirectory(rootDir, parentPath)) {
      is Resolved.Failure -> return MutationOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved
    }
    val target = parent.target.resolve(name)
    if (lstat(target) != null) return MutationOutcome.Failure(ALREADY_EXISTS)
    return try {
      Files.createDirectory(target)
      MutationOutcome.Success(name = name)
    } catch (_: IOException) {
      MutationOutcome.Failure(COMMAND_FAILED)
    } catch (_: SecurityException) {
      MutationOutcome.Failure(COMMAND_FAILED)
    }
  }

  fun renameEntry(root: String, path: List<String>, newName: String): MutationOutcome {
    if (path.isEmpty() || !isValidPath(path) || !isValidEntryName(newName)) {
      return MutationOutcome.Failure(INVALID_PATH)
    }
    val parentPath = path.dropLast(1)
    if (!isValidPath(parentPath + newName)) return MutationOutcome.Failure(INVALID_PATH)
    val rootDir = rootFor(root) ?: return MutationOutcome.Failure(INVALID_PATH)
    val parent = when (val resolved = resolveDirectory(rootDir, parentPath)) {
      is Resolved.Failure -> return MutationOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved
    }
    val source = parent.target.resolve(path.last())
    if (lstat(source) == null) return MutationOutcome.Failure(NOT_FOUND)
    val destination = parent.target.resolve(newName)
    if (source == destination) return MutationOutcome.Success(name = newName)
    if (lstat(destination) != null) return MutationOutcome.Failure(ALREADY_EXISTS)
    return try {
      Files.move(source, destination)
      MutationOutcome.Success(name = newName)
    } catch (_: IOException) {
      MutationOutcome.Failure(COMMAND_FAILED)
    } catch (_: SecurityException) {
      MutationOutcome.Failure(COMMAND_FAILED)
    }
  }

  /**
   * Deletes a file, symlink, or directory under [root]. Never deletes the root
   * itself, and never follows symlinks during recursive directory deletion.
   */
  fun deleteEntry(root: String, path: List<String>): MutationOutcome {
    if (path.isEmpty() || !isValidPath(path)) return MutationOutcome.Failure(INVALID_PATH)
    val rootDir = rootFor(root) ?: return MutationOutcome.Failure(INVALID_PATH)
    val parent = when (val resolved = resolveDirectory(rootDir, path.dropLast(1))) {
      is Resolved.Failure -> return MutationOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved
    }
    val target = parent.target.resolve(path.last())
    val attributes = lstat(target) ?: return MutationOutcome.Failure(NOT_FOUND)
    if (attributes.isSymbolicLink || !attributes.isDirectory) {
      return try {
        Files.delete(target)
        MutationOutcome.Success(name = path.last())
      } catch (_: IOException) {
        MutationOutcome.Failure(COMMAND_FAILED)
      } catch (_: SecurityException) {
        MutationOutcome.Failure(COMMAND_FAILED)
      }
    }
    if (!staysUnderRoot(parent.root, target)) return MutationOutcome.Failure(INVALID_PATH)
    return try {
      deleteDirectoryTree(target)
      MutationOutcome.Success(name = path.last())
    } catch (_: IOException) {
      MutationOutcome.Failure(COMMAND_FAILED)
    } catch (_: SecurityException) {
      MutationOutcome.Failure(COMMAND_FAILED)
    }
  }

  /**
   * Imports one stream from Android storage into [root]/[parentPath] without
   * overwriting existing entries (auto-suffixes ` (1)`, ` (2)`, … on collision).
   */
  fun importStream(
    root: String,
    parentPath: List<String>,
    rawFileName: String,
    input: InputStream,
    maxBytes: Long = IMPORT_MAX_FILE_BYTES,
  ): MutationOutcome {
    if (!isValidPath(parentPath)) return MutationOutcome.Failure(INVALID_PATH)
    val rootDir = rootFor(root) ?: return MutationOutcome.Failure(INVALID_PATH)
    val parent = when (val resolved = resolveDirectory(rootDir, parentPath)) {
      is Resolved.Failure -> return MutationOutcome.Failure(resolved.errorCode)
      is Resolved.Found -> resolved
    }
    val sanitized = sanitizeImportName(rawFileName)
    val finalName = chooseUniqueName(parent.target, sanitized) ?: return MutationOutcome.Failure(ALREADY_EXISTS)
    if (!isValidPath(parentPath + finalName)) return MutationOutcome.Failure(INVALID_PATH)
    val target = parent.target.resolve(finalName)
    var copied = 0L
    try {
      Files.newOutputStream(
        target,
        StandardOpenOption.CREATE_NEW,
        StandardOpenOption.WRITE,
        LinkOption.NOFOLLOW_LINKS,
      ).use { output ->
        val buffer = ByteArray(32 * 1024)
        while (true) {
          val n = input.read(buffer)
          if (n < 0) break
          copied += n
          if (copied > maxBytes) {
            output.close()
            runCatching { Files.deleteIfExists(target) }
            return MutationOutcome.Failure(TOO_LARGE)
          }
          output.write(buffer, 0, n)
        }
      }
      return MutationOutcome.Success(name = finalName, byteCount = copied)
    } catch (_: IOException) {
      runCatching { Files.deleteIfExists(target) }
      return MutationOutcome.Failure(COMMAND_FAILED)
    } catch (_: SecurityException) {
      runCatching { Files.deleteIfExists(target) }
      return MutationOutcome.Failure(COMMAND_FAILED)
    }
  }

  /**
   * Streams every regular file below a guest directory into one ZIP archive,
   * skipping heavyweight build/VCS folders in [DEFAULT_EXCLUDED_DIRS] as well
   * as symlinks, special files, undecodable names, and anything past
   * EXPORT_MAX_DEPTH.
   */
  fun exportZip(
    root: String,
    path: List<String>,
    output: OutputStream,
    isCancelled: () -> Boolean = { false },
    onProgress: (ExportProgress) -> Unit = {},
  ): ExportOutcome {
    val scan = scanExportTree(root, path, isCancelled, onProgress)
    if (scan is ExportScan.Failure) return ExportOutcome.Failure(scan.errorCode)
    val scanned = scan as ExportScan.Ready
    var skipped = scanned.skippedCount
    var copied = 0
    var copiedBytes = 0L
    var lastReportedBytes = 0L

    onProgress(ExportProgress("zipping", scanned.files.size, 0, scanned.files.size, 0L, scanned.totalBytes))
    val buffer = ByteArray(32 * 1024)
    ZipOutputStream(BufferedOutputStream(output, 64 * 1024)).use { zip ->
      zip.setLevel(Deflater.BEST_SPEED)
      for (file in scanned.files) {
        if (isCancelled()) return ExportOutcome.Failure(CANCELLED)
        if (!staysUnderCanonicalRoot(scanned.canonicalRoot, file.path)) {
          skipped += 1
          continue
        }
        val entryName = file.relativePath.joinToString("/")
        try {
          Files.newInputStream(file.path, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS).use { input ->
            zip.putNextEntry(ZipEntry(entryName))
            while (true) {
              if (isCancelled()) return ExportOutcome.Failure(CANCELLED)
              val n = input.read(buffer)
              if (n < 0) break
              zip.write(buffer, 0, n)
            }
            zip.closeEntry()
          }
          copied += 1
          copiedBytes += file.sizeBytes
          if (copied % 25 == 0 || copiedBytes - lastReportedBytes >= 512 * 1024L || copied == scanned.files.size) {
            lastReportedBytes = copiedBytes
            onProgress(ExportProgress("zipping", scanned.files.size, copied, scanned.files.size, copiedBytes, scanned.totalBytes))
          }
        } catch (_: IOException) {
          skipped += 1
        } catch (_: SecurityException) {
          skipped += 1
        }
      }
    }
    return ExportOutcome.Success(copied, copiedBytes, skipped)
  }

  /** Exports one regular file into [sink]. */
  fun exportSingleFile(root: String, path: List<String>, sink: ExportSink): ExportOutcome {
    val resolved = when (val outcome = resolveRegularFile(root, path, EXPORT_MAX_BYTES)) {
      is ResolvedFileOutcome.Failure -> return ExportOutcome.Failure(outcome.errorCode)
      is ResolvedFileOutcome.Success -> outcome
    }
    return try {
      Files.newInputStream(resolved.file.toPath(), StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS).use { input ->
        sink.writeFile(listOf(resolved.name), input)
      }
      ExportOutcome.Success(fileCount = 1, byteCount = resolved.sizeBytes, skippedCount = 0)
    } catch (_: IOException) {
      ExportOutcome.Failure(COMMAND_FAILED)
    } catch (_: SecurityException) {
      ExportOutcome.Failure(COMMAND_FAILED)
    }
  }

  private sealed interface ExportScan {
    class Ready(
      val canonicalRoot: Path,
      val files: List<ExportFile>,
      val totalBytes: Long,
      val skippedCount: Int,
    ) : ExportScan

    data class Failure(val errorCode: String) : ExportScan
  }

  private fun scanExportTree(
    root: String,
    path: List<String>,
    isCancelled: () -> Boolean,
    onProgress: (ExportProgress) -> Unit,
  ): ExportScan {
    if (!isValidPath(path)) return ExportScan.Failure(INVALID_PATH)
    val rootDir = rootFor(root) ?: return ExportScan.Failure(INVALID_PATH)
    val resolved = when (val result = resolveDirectory(rootDir, path)) {
      is Resolved.Failure -> return ExportScan.Failure(result.errorCode)
      is Resolved.Found -> result
    }
    val canonicalRoot = try {
      resolved.root.toRealPath()
    } catch (_: IOException) {
      return ExportScan.Failure(INVALID_PATH)
    } catch (_: SecurityException) {
      return ExportScan.Failure(INVALID_PATH)
    }
    val files = ArrayList<ExportFile>()
    var skipped = 0
    var totalBytes = 0L
    val pending = ArrayDeque<Pair<Path, List<String>>>()
    pending.addLast(resolved.target to emptyList())
    while (pending.isNotEmpty()) {
      if (isCancelled()) return ExportScan.Failure(CANCELLED)
      val (directory, relative) = pending.removeFirst()
      val stream: DirectoryStream<Path> = try {
        Files.newDirectoryStream(directory)
      } catch (_: IOException) {
        skipped += 1
        continue
      } catch (_: SecurityException) {
        skipped += 1
        continue
      }
      try {
        for (entry in stream) {
          if (isCancelled()) return ExportScan.Failure(CANCELLED)
          val name = decodedName(directory, entry)
          val attributes = lstat(entry)
          if (name == null || attributes == null || attributes.isSymbolicLink) {
            skipped += 1
            continue
          }
          val entryRelative = relative + name
          when {
            attributes.isDirectory -> {
              if (name in DEFAULT_EXCLUDED_DIRS) {
                skipped += 1
              } else if (entryRelative.size >= EXPORT_MAX_DEPTH) {
                skipped += 1
              } else {
                pending.addLast(entry to entryRelative)
              }
            }
            attributes.isRegularFile -> {
              val size = attributes.size().coerceAtLeast(0)
              totalBytes += size
              if (files.size >= EXPORT_MAX_FILES || totalBytes > EXPORT_MAX_BYTES) {
                return ExportScan.Failure(TOO_LARGE)
              }
              files += ExportFile(entryRelative, entry, size)
              if (files.size % 100 == 0) {
                onProgress(ExportProgress("scanning", files.size, 0, files.size, 0L, totalBytes))
              }
            }
            else -> skipped += 1
          }
        }
      } catch (_: RuntimeException) {
        // DirectoryIteratorException: keep what was listed, as list() does.
      } finally {
        try {
          stream.close()
        } catch (_: IOException) {
          // Nothing useful to report.
        }
      }
    }
    return ExportScan.Ready(canonicalRoot, files, totalBytes, skipped)
  }

  private fun deleteDirectoryTree(root: Path) {
    val stack = ArrayDeque<Pair<Path, Boolean>>()
    stack.addLast(root to false)
    while (stack.isNotEmpty()) {
      val (current, visited) = stack.removeLast()
      if (visited) {
        Files.delete(current)
        continue
      }
      stack.addLast(current to true)
      Files.newDirectoryStream(current).use { stream ->
        for (child in stream) {
          val attributes = lstat(child) ?: continue
          if (attributes.isDirectory && !attributes.isSymbolicLink) {
            stack.addLast(child to false)
          } else {
            Files.delete(child)
          }
        }
      }
    }
  }

  private fun rootFor(root: String): File? = when (root) {
    ROOT_HOME -> homeRoot
    ROOT_WORKSPACE -> workspaceRoot
    else -> null
  }

  private fun resolveDirectory(rootDir: File, components: List<String>): Resolved {
    val root = rootDir.toPath()
    val rootAttributes = lstat(root)
    if (rootAttributes == null || rootAttributes.isSymbolicLink || !rootAttributes.isDirectory) {
      return Resolved.Failure(NOT_FOUND)
    }
    var current = root
    for (component in components) {
      current = current.resolve(component)
      val attributes = lstat(current) ?: return Resolved.Failure(NOT_FOUND)
      if (attributes.isSymbolicLink) return Resolved.Failure(INVALID_PATH)
      if (!attributes.isDirectory) return Resolved.Failure(NOT_FOUND)
    }
    if (!staysUnderRoot(root, current)) return Resolved.Failure(INVALID_PATH)
    return Resolved.Found(root, current)
  }

  private fun staysUnderRoot(root: Path, target: Path): Boolean = try {
    staysUnderCanonicalRoot(root.toRealPath(), target)
  } catch (_: IOException) {
    false
  } catch (_: SecurityException) {
    false
  }

  private fun staysUnderCanonicalRoot(canonicalRoot: Path, target: Path): Boolean = try {
    // Every component below the root was already lstat-checked, so following
    // links here only resolves the root's own ancestors (e.g. /data/user/0).
    val canonicalTarget = target.toRealPath()
    canonicalTarget == canonicalRoot || canonicalTarget.startsWith(canonicalRoot)
  } catch (_: IOException) {
    false
  } catch (_: SecurityException) {
    false
  }

  private fun readRange(file: Path, offset: Long, maxBytes: Int): ByteArray {
    Files.newByteChannel(file, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS).use { channel ->
      channel.position(offset)
      val buffer = ByteBuffer.allocate(maxBytes)
      while (buffer.hasRemaining()) {
        if (channel.read(buffer) < 0) break
      }
      return buffer.array().copyOf(buffer.position())
    }
  }

  private fun entryFor(name: String, entry: Path): Entry {
    val attributes = lstat(entry) ?: return Entry(name, EntryKind.OTHER, 0L, 0L, null)
    val mtime = attributes.lastModifiedTime().toMillis().coerceAtLeast(0L)
    return when {
      attributes.isSymbolicLink -> Entry(name, EntryKind.SYMLINK, 0L, mtime, readSymlinkTarget(entry))
      attributes.isDirectory -> Entry(name, EntryKind.DIRECTORY, 0L, mtime, null)
      attributes.isRegularFile -> Entry(name, EntryKind.FILE, attributes.size().coerceAtLeast(0L), mtime, null)
      else -> Entry(name, EntryKind.OTHER, 0L, mtime, null)
    }
  }

  private fun readSymlinkTarget(entry: Path): String? = try {
    val raw = Files.readSymbolicLink(entry).toString()
    val cleaned = raw.filterNot { it < ' ' || it == '\u007f' }
    if (cleaned.isEmpty()) null else cleaned.take(MAX_SYMLINK_TARGET_CHARS)
  } catch (_: IOException) {
    null
  } catch (_: SecurityException) {
    null
  }

  private fun chooseUniqueName(directory: Path, desired: String): String? {
    if (lstat(directory.resolve(desired)) == null) return desired
    val dot = desired.lastIndexOf('.')
    val hasExt = dot > 0 && dot < desired.length - 1
    val stem = if (hasExt) desired.substring(0, dot) else desired
    val ext = if (hasExt) desired.substring(dot) else ""
    for (suffix in 1..100) {
      val candidate = "$stem ($suffix)$ext"
      if (isValidEntryName(candidate) && lstat(directory.resolve(candidate)) == null) return candidate
    }
    return null
  }

  companion object {
    private const val ROOT_HOME = "home"
    private const val ROOT_WORKSPACE = "workspace"
    private const val INVALID_PATH = "invalid_path"
    private const val NOT_FOUND = "not_found"
    private const val TOO_LARGE = "too_large"
    private const val COMMAND_FAILED = "command_failed"
    private const val BINARY_OR_INVALID_TEXT = "binary_or_invalid_text"
    private const val ALREADY_EXISTS = "already_exists"
    private const val CANCELLED = "cancelled"
    private const val MAX_PATH_COMPONENTS = 16
    private const val MAX_PATH_COMPONENT_BYTES = 255
    private const val MAX_QUOTED_PATH_LENGTH = 2048
    private const val MAX_SYMLINK_TARGET_CHARS = 512

    /** Mirrors GUEST_FILE_LIST_LIMIT in src/files/fileExplorer.ts. */
    const val LIST_LIMIT = 1_000
    const val LIST_SCAN_LIMIT = 5_000

    /** Mirrors GUEST_FILE_PREVIEW_LIMIT_BYTES in src/files/fileExplorer.ts. */
    const val PREVIEW_LIMIT_BYTES = 65_536

    /** Max size for inline image preview. */
    const val IMAGE_MAX_BYTES = 10L * 1024 * 1024

    /** Max size for a single file imported from Android storage. */
    const val IMPORT_MAX_FILE_BYTES = 256L * 1024 * 1024

    /** Mirrors GUEST_FILE_EXPORT_MAX_FILES in src/files/fileExplorer.ts. */
    const val EXPORT_MAX_FILES = 20_000

    /** Mirrors GUEST_FILE_EXPORT_MAX_BYTES in src/files/fileExplorer.ts. */
    const val EXPORT_MAX_BYTES = 2L * 1024 * 1024 * 1024

    const val EXPORT_MAX_DEPTH = 32

    val DEFAULT_EXCLUDED_DIRS = setOf(".git", "node_modules", "__pycache__", ".venv", ".gradle", "build", "dist")

    /**
     * Makes one path component safe for shared storage, which is often
     * FAT-like: reserved characters and control characters become '_'.
     */
    fun exportSafeName(name: String): String {
      val cleaned = buildString(name.length) {
        for (char in name) append(if (char < ' ' || char == '\u007f' || char in "\"*/:<>?\\|") '_' else char)
      }.trimEnd(' ', '.')
      return cleaned.ifEmpty { "_" }
    }

    /**
     * Names the export's top-level folder after the exported directory (or
     * root) plus a timestamp, so repeated exports never merge or overwrite.
     */
    fun exportFolderName(root: String, path: List<String>, timestamp: String): String =
      "${exportSafeName(path.lastOrNull() ?: root)}-$timestamp"

    fun sanitizeImportName(raw: String): String {
      val base = raw.substringAfterLast('/').substringAfterLast('\\').trim()
      val cleaned = buildString(base.length) {
        for (char in base) {
          if (char == '\u0000' || char == '/' || char == '\\' || char < ' ' || char == '\u007f') {
            append('_')
          } else {
            append(char)
          }
        }
      }
      val nonDot = if (cleaned.isEmpty() || cleaned == "." || cleaned == "..") "imported-file" else cleaned
      // Trim UTF-8 byte length to <= 200 to leave room for collision suffixes.
      var result = nonDot
      while (result.toByteArray(StandardCharsets.UTF_8).size > 200 && result.length > 1) {
        result = result.dropLast(1)
      }
      return if (isValidEntryName(result)) result else "imported-file"
    }

    fun isValidEntryName(component: String): Boolean =
      component.isNotEmpty() &&
        component != "." &&
        component != ".." &&
        !component.contains('/') &&
        !component.contains('\u0000') &&
        hasWellFormedSurrogates(component) &&
        component.toByteArray(StandardCharsets.UTF_8).size <= MAX_PATH_COMPONENT_BYTES

    /**
     * Mirrors isValidGuestFilePath in src/files/fileExplorer.ts, including
     * the cumulative shell-quoted length the PTY command enforced.
     */
    fun isValidPath(path: List<String>): Boolean {
      if (path.size > MAX_PATH_COMPONENTS) return false
      var quotedLength = 0
      for (component in path) {
        if (!isValidEntryName(component)) return false
        // shellQuote wraps in single quotes and turns each ' into '\''.
        quotedLength += component.length + 2 + 3 * component.count { it == '\'' }
        if (quotedLength > MAX_QUOTED_PATH_LENGTH) return false
      }
      return true
    }

    /**
     * Trims up to 3 trailing bytes if a chunk boundary cut through a multi-byte
     * UTF-8 sequence, so incremental chunks decode cleanly.
     */
    internal fun trimTrailingIncompleteUtf8(bytes: ByteArray): Int {
      val len = bytes.size
      if (len == 0) return 0
      // Walk back at most 3 bytes looking for a UTF-8 lead byte.
      val lookback = minOf(3, len)
      for (back in 1..lookback) {
        val b = bytes[len - back].toInt() and 0xff
        if ((b and 0x80) == 0) return len // ASCII byte ends a complete char
        if ((b and 0xc0) != 0x80) {
          val expectedLen = when {
            (b and 0xe0) == 0xc0 -> 2
            (b and 0xf0) == 0xe0 -> 3
            (b and 0xf8) == 0xf0 -> 4
            else -> return len // Invalid lead byte; let strict decoder reject it
          }
          return if (back < expectedLen) len - back else len
        }
      }
      return len
    }

    internal fun decodeStrictText(bytes: ByteArray, length: Int): String? {
      val decoder = StandardCharsets.UTF_8.newDecoder()
        .onMalformedInput(CodingErrorAction.REPORT)
        .onUnmappableCharacter(CodingErrorAction.REPORT)
      val text = try {
        decoder.decode(ByteBuffer.wrap(bytes, 0, length)).toString()
      } catch (_: CharacterCodingException) {
        return null
      }
      for (index in 0 until text.length) {
        val ch = text[index].code
        if ((ch in 0x00..0x08) || ch == 0x0b || ch == 0x0c || (ch in 0x0e..0x1f) || ch == 0x7f) {
          return null
        }
      }
      return text
    }

    private fun hasWellFormedSurrogates(value: String): Boolean {
      var index = 0
      while (index < value.length) {
        val char = value[index]
        if (Character.isHighSurrogate(char)) {
          if (index + 1 >= value.length || !Character.isLowSurrogate(value[index + 1])) return false
          index += 2
          continue
        }
        if (Character.isLowSurrogate(char)) return false
        index += 1
      }
      return true
    }

    private fun lstat(path: Path): BasicFileAttributes? = try {
      Files.readAttributes(path, BasicFileAttributes::class.java, LinkOption.NOFOLLOW_LINKS)
    } catch (_: IOException) {
      null
    } catch (_: SecurityException) {
      null
    }

    /**
     * Returns the entry's name, or null when its on-disk bytes are not valid
     * UTF-8. The platform decodes names lossily, so a name that does not
     * resolve back to the same path bytes was not valid UTF-8; the shell
     * query hid exactly those names behind hiddenInvalidNameCount.
     */
    private fun decodedName(directory: Path, entry: Path): String? {
      val name = entry.fileName?.toString() ?: return null
      if (name.isEmpty() || name == "." || name == ".." || name.contains('/') || name.contains('\u0000')) {
        return null
      }
      val roundTrip = try {
        directory.resolve(name)
      } catch (_: RuntimeException) {
        return null
      }
      return if (roundTrip == entry) name else null
    }
  }
}
