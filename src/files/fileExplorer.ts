import {PermissionsAndroid, Platform} from 'react-native';
import nativeTerminalRuntime, {
  type Spec as TerminalRuntimeSpec,
} from '../native/NativeTerminalRuntime';
import {buildZshCommand, buildZshScriptCommand, CLAUDE_COMMAND, shellQuote} from '../terminal/commandFactory';
import {createRequestIdFactory} from '../terminal/requestIds';

export type GuestFileRoot = 'home' | 'workspace';
export type GuestFilePath = readonly string[];
export type GuestFileEntry = Readonly<{
  name: string;
  kind: 'directory' | 'file' | 'symlink' | 'other';
  sizeBytes: number;
  lastModifiedMs?: number;
  symlinkTarget?: string;
}>;

export type GuestFileExplorerErrorCode =
  | 'internal_error'
  | 'invalid_request'
  | 'invalid_path'
  | 'command_failed'
  | 'invalid_output'
  | 'not_found'
  | 'too_large'
  | 'binary_or_invalid_text'
  | 'already_exists'
  | 'cancelled'
  | 'import_cancelled'
  | 'unsupported';

export type GuestDirectoryResult =
  | Readonly<{
      kind: 'success';
      entries: readonly GuestFileEntry[];
      truncated: boolean;
      hiddenInvalidNameCount: number;
      totalCount?: number;
    }>
  | Readonly<{kind: 'error'; errorCode: GuestFileExplorerErrorCode}>;

export type GuestFileContentResult =
  | Readonly<{
      kind: 'success';
      content: string;
      sizeBytes: number;
      offset?: number;
      nextOffset?: number;
      hasMore?: boolean;
    }>
  | Readonly<{kind: 'error'; errorCode: GuestFileExplorerErrorCode}>;

export type GuestImageResult =
  | Readonly<{kind: 'success'; fileUri: string; sizeBytes: number}>
  | Readonly<{kind: 'error'; errorCode: GuestFileExplorerErrorCode}>;

export type GuestMutationResult =
  | Readonly<{kind: 'success'; name?: string; byteCount?: number}>
  | Readonly<{kind: 'error'; errorCode: GuestFileExplorerErrorCode}>;

export type GuestImportResult =
  | Readonly<{kind: 'success'; importedNames: readonly string[]; byteCount: number; skippedCount: number}>
  | Readonly<{kind: 'error'; errorCode: GuestFileExplorerErrorCode}>;

export type GuestExportProgress =
  | Readonly<{status: 'idle'}>
  | Readonly<{
      status: 'working';
      phase: string;
      scannedFiles: number;
      copiedFiles: number;
      totalFiles: number;
      copiedBytes: number;
      totalBytes: number;
    }>;

export const GUEST_FILE_LIST_LIMIT = 1_000 as const;
export const GUEST_FILE_PREVIEW_LIMIT_BYTES = 65_536 as const;
export const GUEST_FILE_PREVIEW_MAX_BYTES = 512 * 1024;

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);

export function isPreviewableImageName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return false;
  return IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** Sorts folders first, then alphabetically (case-insensitive) by name. */
export function sortGuestEntries(entries: readonly GuestFileEntry[]): readonly GuestFileEntry[] {
  return [...entries].sort((left, right) => {
    const leftIsDir = left.kind === 'directory';
    const rightIsDir = right.kind === 'directory';
    if (leftIsDir !== rightIsDir) return leftIsDir ? -1 : 1;
    return (
      left.name.localeCompare(right.name, undefined, {sensitivity: 'base'}) ||
      (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
    );
  });
}

export function buildGuestShellPath(root: GuestFileRoot, path: GuestFilePath): string {
  const base = root === 'home' ? '"$HOME"' : "'/workspace'";
  if (path.length === 0) return base;
  return `${base}/${path.map(shellQuote).join('/')}`;
}

export function buildOpenInFolderCommand(
  root: GuestFileRoot,
  path: GuestFilePath,
  target: 'shell' | 'claude' | 'codex' | 'opencode',
): string {
  const dir = buildGuestShellPath(root, path);
  if (target === 'claude') return buildZshCommand(`cd ${dir} && exec ${CLAUDE_COMMAND}`);
  if (target === 'codex') return buildZshCommand(`cd ${dir} && exec codex`);
  if (target === 'opencode') return buildZshScriptCommand(`cd ${dir} && exec opencode`);
  return buildZshCommand(`cd ${dir} && exec zsh -l`);
}

export type CachedDirectoryListing = Readonly<{
  entries: readonly GuestFileEntry[];
  truncated: boolean;
  hiddenInvalidNameCount: number;
  totalCount?: number;
  fetchedAtMs: number;
}>;

/** Bounded in-memory LRU directory cache for instant back/reopen navigation. */
export class GuestDirectoryCache {
  private readonly store = new Map<string, CachedDirectoryListing>();
  private readonly maxEntries: number;

  constructor(maxEntries = 32) {
    this.maxEntries = maxEntries;
  }

  private key(root: GuestFileRoot, path: GuestFilePath): string {
    return `${root}\0${path.join('\0')}`;
  }

  get(root: GuestFileRoot, path: GuestFilePath): CachedDirectoryListing | undefined {
    const k = this.key(root, path);
    const hit = this.store.get(k);
    if (hit === undefined) return undefined;
    // Refresh LRU order.
    this.store.delete(k);
    this.store.set(k, hit);
    return hit;
  }

  set(root: GuestFileRoot, path: GuestFilePath, value: CachedDirectoryListing): void {
    const k = this.key(root, path);
    this.store.delete(k);
    this.store.set(k, value);
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.store.delete(oldest);
    }
  }

  invalidate(root: GuestFileRoot, path: GuestFilePath): void {
    this.store.delete(this.key(root, path));
  }

  invalidatePrefix(root: GuestFileRoot, path: GuestFilePath): void {
    const prefix = this.key(root, path);
    for (const k of [...this.store.keys()]) {
      if (k === prefix || k.startsWith(`${prefix}\0`)) {
        this.store.delete(k);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

const MAX_PATH_COMPONENTS = 16;
const MAX_PATH_COMPONENT_BYTES = 255;
const MAX_QUOTED_PATH_LENGTH = 2048;
const FILE_KINDS: readonly GuestFileEntry['kind'][] = [
  'directory',
  'file',
  'symlink',
  'other',
];

const nextRequestId = createRequestIdFactory('files');

function isGuestFileRoot(value: unknown): value is GuestFileRoot {
  return value === 'home' || value === 'workspace';
}

function hasWellFormedSurrogates(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function isValidGuestFilePath(path: unknown): path is GuestFilePath {
  if (!Array.isArray(path) || path.length > MAX_PATH_COMPONENTS) return false;
  let quotedLength = 0;
  for (const component of path) {
    if (
      typeof component !== 'string' ||
      component.length === 0 ||
      component === '.' ||
      component === '..' ||
      component.includes('/') ||
      component.includes('\0') ||
      !hasWellFormedSurrogates(component) ||
      new TextEncoder().encode(component).byteLength > MAX_PATH_COMPONENT_BYTES
    ) {
      return false;
    }
    quotedLength += shellQuote(component).length;
    if (quotedLength > MAX_QUOTED_PATH_LENGTH) return false;
  }
  return true;
}

function safeEntryName(value: string): boolean {
  return (
    value.length > 0 &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\0')
  );
}

/** Native direct-storage file methods. */
export type GuestFileNativeRuntime = Pick<TerminalRuntimeSpec, 'listGuestDirectory' | 'readGuestFile'>;
export type GuestFileExtendedNativeRuntime = Partial<
  Pick<
    TerminalRuntimeSpec,
    | 'listGuestDirectory'
    | 'readGuestFile'
    | 'exportGuestDirectory'
    | 'readGuestExportProgress'
    | 'cancelGuestExport'
    | 'shareGuestFile'
    | 'createGuestEntry'
    | 'renameGuestEntry'
    | 'deleteGuestEntry'
    | 'importGuestFiles'
    | 'writeClipboardText'
  >
>;

const NATIVE_ERROR_CODES: readonly GuestFileExplorerErrorCode[] = [
  'internal_error',
  'invalid_request',
  'invalid_path',
  'not_found',
  'too_large',
  'command_failed',
  'binary_or_invalid_text',
  'already_exists',
  'cancelled',
  'import_cancelled',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nativeRuntimeFor<K extends keyof GuestFileExtendedNativeRuntime>(
  runtime: GuestFileExtendedNativeRuntime | null | undefined,
  method: K,
): NonNullable<GuestFileExtendedNativeRuntime[K]> | null {
  return runtime !== null && runtime !== undefined && typeof runtime[method] === 'function'
    ? (runtime[method] as NonNullable<GuestFileExtendedNativeRuntime[K]>)
    : null;
}

function nativeErrorResult(response: Record<string, unknown>): Readonly<{kind: 'error'; errorCode: GuestFileExplorerErrorCode}> {
  const code = response.errorCode;
  return typeof code === 'string' && (NATIVE_ERROR_CODES as readonly string[]).includes(code)
    ? {kind: 'error', errorCode: code as GuestFileExplorerErrorCode}
    : {kind: 'error', errorCode: 'invalid_output'};
}

function isSafeSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Validates a native listing: entry cap, known kinds, safe sizes and names,
 * unique names, and a truncated flag only on a full page.
 */
export function mapNativeGuestDirectoryResponse(
  response: unknown,
  requestId: string,
): GuestDirectoryResult {
  const invalid = (): GuestDirectoryResult => ({kind: 'error', errorCode: 'invalid_output'});
  if (!isRecord(response) || response.requestId !== requestId) return invalid();
  if (response.status === 'error') return nativeErrorResult(response);
  if (response.status !== 'success') return invalid();
  const {entries: rawEntries, truncated, hiddenInvalidNameCount, totalCount} = response;
  if (!Array.isArray(rawEntries) || typeof truncated !== 'boolean' || !isSafeSize(hiddenInvalidNameCount)) {
    return invalid();
  }
  if (rawEntries.length + hiddenInvalidNameCount > GUEST_FILE_LIST_LIMIT) return invalid();
  const entries: GuestFileEntry[] = [];
  const seenNames = new Set<string>();
  for (const raw of rawEntries) {
    if (!isRecord(raw)) return invalid();
    const {name, kind, sizeBytes, lastModifiedMs, symlinkTarget} = raw;
    if (typeof name !== 'string' || !hasWellFormedSurrogates(name) || !safeEntryName(name)) return invalid();
    if (!FILE_KINDS.includes(kind as GuestFileEntry['kind'])) return invalid();
    if (!isSafeSize(sizeBytes)) return invalid();
    if (seenNames.has(name)) return invalid();
    seenNames.add(name);
    const entry: GuestFileEntry = {
      name,
      kind: kind as GuestFileEntry['kind'],
      sizeBytes,
      ...(isSafeSize(lastModifiedMs) ? {lastModifiedMs} : {}),
      ...(typeof symlinkTarget === 'string' && symlinkTarget.length > 0 ? {symlinkTarget} : {}),
    };
    entries.push(entry);
  }
  if (truncated && entries.length + hiddenInvalidNameCount !== GUEST_FILE_LIST_LIMIT) return invalid();
  return {
    kind: 'success',
    entries,
    truncated,
    hiddenInvalidNameCount,
    ...(isSafeSize(totalCount) ? {totalCount} : {}),
  };
}

/** Maps a native UTF-8 text preview response to the file content result. */
export function mapNativeGuestFileResponse(
  response: unknown,
  requestId: string,
): GuestFileContentResult {
  if (!isRecord(response) || response.requestId !== requestId) {
    return {kind: 'error', errorCode: 'invalid_output'};
  }
  if (response.status === 'error') return nativeErrorResult(response);
  if (response.status !== 'success') return {kind: 'error', errorCode: 'invalid_output'};
  const {text, sizeBytes, offset, nextOffset, hasMore} = response;
  if (typeof text !== 'string' || !isSafeSize(sizeBytes)) {
    return {kind: 'error', errorCode: 'invalid_output'};
  }
  return {
    kind: 'success',
    content: text,
    sizeBytes,
    ...(isSafeSize(offset) ? {offset} : {}),
    ...(isSafeSize(nextOffset) ? {nextOffset} : {}),
    ...(typeof hasMore === 'boolean' ? {hasMore} : {}),
  };
}

export type GuestExportErrorCode =
  | 'internal_error'
  | 'invalid_request'
  | 'invalid_path'
  | 'invalid_output'
  | 'not_found'
  | 'too_large'
  | 'command_failed'
  | 'permission_denied'
  | 'busy'
  | 'cancelled'
  | 'unsupported';

export type GuestExportResult =
  | Readonly<{
      kind: 'success';
      destination: string;
      fileCount: number;
      byteCount: number;
      skippedCount: number;
    }>
  | Readonly<{kind: 'error'; errorCode: GuestExportErrorCode}>;

/** Mirrors EXPORT_MAX_FILES / EXPORT_MAX_BYTES in GuestFileBrowser.kt. */
export const GUEST_FILE_EXPORT_MAX_FILES = 20_000 as const;
export const GUEST_FILE_EXPORT_MAX_BYTES = 2 * 1024 ** 3;

const EXPORT_ERROR_CODES: readonly GuestExportErrorCode[] = [
  'internal_error',
  'invalid_request',
  'invalid_path',
  'not_found',
  'too_large',
  'command_failed',
  'permission_denied',
  'busy',
  'cancelled',
];

export type GuestExportNativeRuntime = Pick<TerminalRuntimeSpec, 'exportGuestDirectory'>;

export function mapNativeGuestExportResponse(response: unknown, requestId: string): GuestExportResult {
  if (!isRecord(response) || response.requestId !== requestId) {
    return {kind: 'error', errorCode: 'invalid_output'};
  }
  if (response.status === 'error') {
    const code = response.errorCode;
    return typeof code === 'string' && (EXPORT_ERROR_CODES as readonly string[]).includes(code)
      ? {kind: 'error', errorCode: code as GuestExportErrorCode}
      : {kind: 'error', errorCode: 'invalid_output'};
  }
  const {destination, fileCount, byteCount, skippedCount} = response;
  if (
    response.status !== 'success' ||
    typeof destination !== 'string' ||
    destination.length === 0 ||
    !isSafeSize(fileCount) ||
    !isSafeSize(byteCount) ||
    !isSafeSize(skippedCount)
  ) {
    return {kind: 'error', errorCode: 'invalid_output'};
  }
  return {kind: 'success', destination, fileCount, byteCount, skippedCount};
}

/**
 * Android 7-9 need WRITE_EXTERNAL_STORAGE to write the public Download
 * folder; 10+ write through MediaStore without any permission.
 */
async function ensureDownloadsWritable(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) >= 29) return true;
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export type GuestExportOptions = Readonly<{
  format?: 'zip' | 'file';
}>;

/**
 * Exports a guest directory as a `.zip` archive (skipping common build/VCS
 * folders) or a single file into the shared Download/Horus folder.
 */
export async function exportGuestDirectory(
  root: GuestFileRoot,
  path: GuestFilePath,
  options?: GuestExportOptions,
  runtime: Partial<GuestExportNativeRuntime> | null = nativeTerminalRuntime,
): Promise<GuestExportResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path)) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  if (options?.format === 'file' && path.length === 0) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  if (runtime === null || runtime === undefined || typeof runtime.exportGuestDirectory !== 'function') {
    return {kind: 'error', errorCode: 'unsupported'};
  }
  if (!(await ensureDownloadsWritable())) return {kind: 'error', errorCode: 'permission_denied'};
  const requestId = nextRequestId('export');
  try {
    const response = await runtime.exportGuestDirectory({
      requestId,
      root,
      path: [...path],
      ...(options?.format !== undefined ? {format: options.format} : {}),
    });
    return mapNativeGuestExportResponse(response, requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

export async function readGuestExportProgress(
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestExportProgress> {
  const fn = nativeRuntimeFor(runtime, 'readGuestExportProgress');
  if (fn === null) return {status: 'idle'};
  try {
    const response = await fn();
    if (!isRecord(response) || response.status !== 'working') return {status: 'idle'};
    return {
      status: 'working',
      phase: typeof response.phase === 'string' ? response.phase : 'zipping',
      scannedFiles: isSafeSize(response.scannedFiles) ? response.scannedFiles : 0,
      copiedFiles: isSafeSize(response.copiedFiles) ? response.copiedFiles : 0,
      totalFiles: isSafeSize(response.totalFiles) ? response.totalFiles : 0,
      copiedBytes: isSafeSize(response.copiedBytes) ? response.copiedBytes : 0,
      totalBytes: isSafeSize(response.totalBytes) ? response.totalBytes : 0,
    };
  } catch {
    return {status: 'idle'};
  }
}

export async function cancelGuestExport(
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<boolean> {
  const fn = nativeRuntimeFor(runtime, 'cancelGuestExport');
  if (fn === null) return false;
  try {
    return Boolean(await fn());
  } catch {
    return false;
  }
}

/** Lists one guest directory directly from app-private storage. */
export async function listGuestDirectory(
  root: GuestFileRoot,
  path: GuestFilePath,
  runtime: Partial<GuestFileNativeRuntime> | null = nativeTerminalRuntime,
): Promise<GuestDirectoryResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path)) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const listFn = nativeRuntimeFor(runtime, 'listGuestDirectory');
  if (listFn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('list');
  try {
    const response = await listFn({
      requestId,
      root,
      path: [...path],
    });
    return mapNativeGuestDirectoryResponse(response, requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

/** Reads a UTF-8 text preview chunk of a regular guest file natively. */
export async function readGuestTextFile(
  root: GuestFileRoot,
  path: GuestFilePath,
  options?: Readonly<{offset?: number; maxBytes?: number}>,
  runtime: Partial<GuestFileNativeRuntime> | null = nativeTerminalRuntime,
): Promise<GuestFileContentResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path) || path.length === 0) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const readFn = nativeRuntimeFor(runtime, 'readGuestFile');
  if (readFn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('read');
  try {
    const response = await readFn({
      requestId,
      root,
      path: [...path],
      ...(options?.offset !== undefined ? {offset: options.offset} : {}),
      ...(options?.maxBytes !== undefined ? {maxBytes: options.maxBytes} : {}),
    });
    return mapNativeGuestFileResponse(response, requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

/** Validates an image file natively and returns its local `file://` URI for native rendering. */
export async function readGuestImageFile(
  root: GuestFileRoot,
  path: GuestFilePath,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestImageResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path) || path.length === 0) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const readFn = nativeRuntimeFor(runtime, 'readGuestFile');
  if (readFn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('image');
  try {
    const response = await readFn({requestId, root, path: [...path], mode: 'image'});
    if (!isRecord(response) || response.requestId !== requestId) {
      return {kind: 'error', errorCode: 'invalid_output'};
    }
    if (response.status === 'error') return nativeErrorResult(response);
    const {fileUri, sizeBytes} = response;
    if (response.status !== 'success' || typeof fileUri !== 'string' || !fileUri.startsWith('file://') || !isSafeSize(sizeBytes)) {
      return {kind: 'error', errorCode: 'invalid_output'};
    }
    return {kind: 'success', fileUri, sizeBytes};
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

function mapMutationResponse(response: unknown, requestId: string): GuestMutationResult {
  if (!isRecord(response) || response.requestId !== requestId) {
    return {kind: 'error', errorCode: 'invalid_output'};
  }
  if (response.status === 'error') return nativeErrorResult(response);
  if (response.status !== 'success') return {kind: 'error', errorCode: 'invalid_output'};
  return {
    kind: 'success',
    ...(typeof response.name === 'string' ? {name: response.name} : {}),
    ...(isSafeSize(response.byteCount) ? {byteCount: response.byteCount} : {}),
  };
}

export async function shareGuestFile(
  root: GuestFileRoot,
  path: GuestFilePath,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestMutationResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path) || path.length === 0) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const fn = nativeRuntimeFor(runtime, 'shareGuestFile');
  if (fn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('share');
  try {
    return mapMutationResponse(await fn({requestId, root, path: [...path]}), requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

/** Creates a new directory under [root]/[parentPath]. */
export async function createGuestEntry(
  root: GuestFileRoot,
  parentPath: GuestFilePath,
  name: string,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestMutationResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(parentPath) || !isValidGuestFilePath([...parentPath, name])) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const fn = nativeRuntimeFor(runtime, 'createGuestEntry');
  if (fn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('create');
  try {
    return mapMutationResponse(await fn({requestId, root, path: [...parentPath], name}), requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

export async function renameGuestEntry(
  root: GuestFileRoot,
  path: GuestFilePath,
  newName: string,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestMutationResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path) || path.length === 0) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  if (!isValidGuestFilePath([...path.slice(0, -1), newName])) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const fn = nativeRuntimeFor(runtime, 'renameGuestEntry');
  if (fn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('rename');
  try {
    return mapMutationResponse(await fn({requestId, root, path: [...path], newName}), requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

export async function deleteGuestEntry(
  root: GuestFileRoot,
  path: GuestFilePath,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestMutationResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path) || path.length === 0) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const fn = nativeRuntimeFor(runtime, 'deleteGuestEntry');
  if (fn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('delete');
  try {
    return mapMutationResponse(await fn({requestId, root, path: [...path]}), requestId);
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

export async function importGuestFiles(
  root: GuestFileRoot,
  path: GuestFilePath,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<GuestImportResult> {
  if (!isGuestFileRoot(root) || !isValidGuestFilePath(path)) {
    return {kind: 'error', errorCode: 'invalid_path'};
  }
  const fn = nativeRuntimeFor(runtime, 'importGuestFiles');
  if (fn === null) return {kind: 'error', errorCode: 'unsupported'};
  const requestId = nextRequestId('import');
  try {
    const response = await fn({requestId, root, path: [...path]});
    if (!isRecord(response) || response.requestId !== requestId) {
      return {kind: 'error', errorCode: 'invalid_output'};
    }
    if (response.status === 'error') return nativeErrorResult(response);
    const {importedNames, byteCount, skippedCount} = response;
    if (
      response.status !== 'success' ||
      !Array.isArray(importedNames) ||
      !importedNames.every(item => typeof item === 'string') ||
      !isSafeSize(byteCount) ||
      !isSafeSize(skippedCount)
    ) {
      return {kind: 'error', errorCode: 'invalid_output'};
    }
    return {kind: 'success', importedNames, byteCount, skippedCount};
  } catch {
    return {kind: 'error', errorCode: 'internal_error'};
  }
}

export async function copyTextToClipboard(
  text: string,
  runtime: GuestFileExtendedNativeRuntime | null = nativeTerminalRuntime,
): Promise<boolean> {
  const fn = nativeRuntimeFor(runtime, 'writeClipboardText');
  if (fn === null) return false;
  try {
    return Boolean(await fn(text));
  } catch {
    return false;
  }
}
