import {shellQuote} from '../src/terminal/commandFactory';
import {
  buildGuestShellPath,
  buildOpenInFolderCommand,
  copyTextToClipboard,
  createGuestEntry,
  deleteGuestEntry,
  exportGuestDirectory,
  GUEST_FILE_LIST_LIMIT,
  GuestDirectoryCache,
  type GuestFileNativeRuntime,
  importGuestFiles,
  isPreviewableImageName,
  listGuestDirectory,
  mapNativeGuestDirectoryResponse,
  mapNativeGuestExportResponse,
  mapNativeGuestFileResponse,
  readGuestImageFile,
  readGuestTextFile,
  renameGuestEntry,
  shareGuestFile,
  sortGuestEntries,
} from '../src/files/fileExplorer';

function shellQuoteForOuterCommand(value: string): string {
  return shellQuote(value).replace(/'/g, "'\\''");
}

describe('guest file explorer native direct-storage queries', () => {
  function nativeRuntime(overrides: {
    list?: (request: {requestId: string; root: string; path: string[]}) => Promise<unknown>;
    read?: (request: {requestId: string; root: string; path: string[]}) => Promise<unknown>;
  } = {}): {
    listGuestDirectory: jest.Mock & GuestFileNativeRuntime['listGuestDirectory'];
    readGuestFile: jest.Mock & GuestFileNativeRuntime['readGuestFile'];
  } {
    return {
      listGuestDirectory: jest.fn(overrides.list ?? (async (request: {requestId: string}) => ({
        requestId: request.requestId,
        status: 'success',
        entries: [
          {name: '.env', kind: 'file', sizeBytes: 12},
          {name: 'folder', kind: 'directory', sizeBytes: 0},
          {name: 'shortcut', kind: 'symlink', sizeBytes: 0},
          {name: 'fifo', kind: 'other', sizeBytes: 0},
        ],
        truncated: false,
        hiddenInvalidNameCount: 1,
      }))),
      readGuestFile: jest.fn(overrides.read ?? (async (request: {requestId: string}) => ({
        requestId: request.requestId,
        status: 'success',
        text: 'hello 🌙\n',
        sizeBytes: new TextEncoder().encode('hello 🌙\n').byteLength,
        offset: 0,
        nextOffset: new TextEncoder().encode('hello 🌙\n').byteLength,
        hasMore: false,
      }))),
    } as unknown as ReturnType<typeof nativeRuntime>;
  }

  test('lists through the native module and reports unsupported when unavailable', async () => {
    const runtime = nativeRuntime();

    await expect(listGuestDirectory('workspace', ['projects', 'λ'], runtime)).resolves.toEqual({
      kind: 'success',
      entries: [
        {name: '.env', kind: 'file', sizeBytes: 12},
        {name: 'folder', kind: 'directory', sizeBytes: 0},
        {name: 'shortcut', kind: 'symlink', sizeBytes: 0},
        {name: 'fifo', kind: 'other', sizeBytes: 0},
      ],
      truncated: false,
      hiddenInvalidNameCount: 1,
    });
    expect(runtime.listGuestDirectory).toHaveBeenCalledWith({
      requestId: expect.stringMatching(/^files-list-[a-z0-9]+$/),
      root: 'workspace',
      path: ['projects', 'λ'],
    });
    await expect(listGuestDirectory('home', [], null)).resolves.toEqual({kind: 'error', errorCode: 'unsupported'});
  });

  test('reads UTF-8 text chunks through the native module and validates responses', async () => {
    const runtime = nativeRuntime();
    const text = 'hello 🌙\n';
    const byteLength = new TextEncoder().encode(text).byteLength;

    await expect(readGuestTextFile('home', ['notes.md'], undefined, runtime)).resolves.toEqual({
      kind: 'success',
      content: text,
      sizeBytes: byteLength,
      offset: 0,
      nextOffset: byteLength,
      hasMore: false,
    });
    expect(runtime.readGuestFile).toHaveBeenCalledWith({
      requestId: expect.stringMatching(/^files-read-[a-z0-9]+$/),
      root: 'home',
      path: ['notes.md'],
    });

    const id = 'files-read-x';
    expect(
      mapNativeGuestFileResponse(
        {requestId: id, status: 'success', text: 'hello 🌙\n', sizeBytes: 100, offset: 0, nextOffset: 11, hasMore: true},
        id,
      ),
    ).toEqual({kind: 'success', content: 'hello 🌙\n', sizeBytes: 100, offset: 0, nextOffset: 11, hasMore: true});
    expect(mapNativeGuestFileResponse({requestId: id, status: 'success', text: '', sizeBytes: 0}, id)).toEqual({
      kind: 'success',
      content: '',
      sizeBytes: 0,
    });
    expect(mapNativeGuestFileResponse({requestId: id, status: 'error', errorCode: 'binary_or_invalid_text'}, id)).toEqual({
      kind: 'error',
      errorCode: 'binary_or_invalid_text',
    });
    expect(mapNativeGuestFileResponse({requestId: id, status: 'error', errorCode: 'too_large'}, id)).toEqual({
      kind: 'error',
      errorCode: 'too_large',
    });
    expect(mapNativeGuestFileResponse({requestId: id, status: 'error', errorCode: 'command_failed'}, id)).toEqual({
      kind: 'error',
      errorCode: 'command_failed',
    });
    expect(mapNativeGuestFileResponse({requestId: id, status: 'error', errorCode: 'bogus'}, id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestFileResponse({requestId: 'other', status: 'success', text: '', sizeBytes: 0}, id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestFileResponse({requestId: id, status: 'success', sizeBytes: 0}, id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
  });

  test('applies listing bounds to native responses', () => {
    const id = 'files-list-x';
    const ok = (extra: Record<string, unknown>) => ({
      requestId: id,
      status: 'success',
      entries: [],
      truncated: false,
      hiddenInvalidNameCount: 0,
      ...extra,
    });
    const full = Array.from({length: GUEST_FILE_LIST_LIMIT}, (_, index) => ({
      name: `entry-${index}`,
      kind: 'file',
      sizeBytes: 1,
    }));

    expect(mapNativeGuestDirectoryResponse(ok({}), id)).toEqual({
      kind: 'success',
      entries: [],
      truncated: false,
      hiddenInvalidNameCount: 0,
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: full, truncated: true}), id)).toMatchObject({
      kind: 'success',
      truncated: true,
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: full.slice(1), truncated: true, hiddenInvalidNameCount: 1}), id)).toMatchObject({
      kind: 'success',
      truncated: true,
      hiddenInvalidNameCount: 1,
    });
    expect(mapNativeGuestDirectoryResponse(ok({truncated: true}), id)).toEqual({kind: 'error', errorCode: 'invalid_output'});
    expect(mapNativeGuestDirectoryResponse(ok({entries: [...full, {name: 'extra', kind: 'file', sizeBytes: 1}]}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: [{name: 'a', kind: 'file', sizeBytes: 1}, {name: 'a', kind: 'file', sizeBytes: 1}]}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: [{name: '..', kind: 'directory', sizeBytes: 0}]}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: [{name: 'a/b', kind: 'file', sizeBytes: 0}]}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: [{name: 'a', kind: 'socket', sizeBytes: 0}]}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({entries: [{name: 'a', kind: 'file', sizeBytes: -1}]}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({hiddenInvalidNameCount: 1.5}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse(ok({requestId: 'other'}), id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
    expect(mapNativeGuestDirectoryResponse({requestId: id, status: 'error', errorCode: 'not_found'}, id)).toEqual({
      kind: 'error',
      errorCode: 'not_found',
    });
    expect(mapNativeGuestDirectoryResponse({requestId: id, status: 'error', errorCode: 'invalid_path'}, id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_path',
    });
    expect(mapNativeGuestDirectoryResponse({requestId: id, status: 'error', errorCode: 'session_limit_reached'}, id)).toEqual({
      kind: 'error',
      errorCode: 'invalid_output',
    });
  });

  test('rejects invalid paths before calling native and maps native rejections', async () => {
    const runtime = nativeRuntime({
      list: async () => { throw new Error('bridge gone'); },
      read: async () => { throw new Error('bridge gone'); },
    });
    await expect(listGuestDirectory('home', ['..'], runtime)).resolves.toEqual({kind: 'error', errorCode: 'invalid_path'});
    await expect(listGuestDirectory('home', ["'".repeat(200), "'".repeat(200), "'".repeat(200)], runtime)).resolves.toEqual({kind: 'error', errorCode: 'invalid_path'});
    await expect(readGuestTextFile('workspace', [], undefined, runtime)).resolves.toEqual({kind: 'error', errorCode: 'invalid_path'});
    expect(runtime.listGuestDirectory).not.toHaveBeenCalled();
    expect(runtime.readGuestFile).not.toHaveBeenCalled();
    await expect(listGuestDirectory('home', [], runtime)).resolves.toEqual({kind: 'error', errorCode: 'internal_error'});
    await expect(readGuestTextFile('home', ['a'], undefined, runtime)).resolves.toEqual({kind: 'error', errorCode: 'internal_error'});
  });
});

describe('guest export to Downloads', () => {
  test('exports through the native module and validates its response', async () => {
    const exportMock = jest.fn(async (request: {requestId: string; root: string; path: string[]; format?: string}) => ({
      requestId: request.requestId,
      status: 'success',
      destination: 'Download/Horus/src-20261217-120000.zip',
      fileCount: 3,
      byteCount: 42,
      skippedCount: 1,
    }));
    const runtime = {exportGuestDirectory: exportMock} as never;

    await expect(exportGuestDirectory('workspace', ['src'], {format: 'zip'}, runtime)).resolves.toEqual({
      kind: 'success',
      destination: 'Download/Horus/src-20261217-120000.zip',
      fileCount: 3,
      byteCount: 42,
      skippedCount: 1,
    });
    expect(exportMock).toHaveBeenCalledWith(expect.objectContaining({root: 'workspace', path: ['src'], format: 'zip'}));

    await expect(exportGuestDirectory('workspace', ['..'], undefined, runtime)).resolves.toEqual({kind: 'error', errorCode: 'invalid_path'});
    await expect(exportGuestDirectory('workspace', [], {format: 'file'}, runtime)).resolves.toEqual({kind: 'error', errorCode: 'invalid_path'});
    await expect(exportGuestDirectory('home', [], undefined, null)).resolves.toEqual({kind: 'error', errorCode: 'unsupported'});
    expect(exportMock).toHaveBeenCalledTimes(1);
  });

  test('maps native export errors and rejects malformed success payloads', () => {
    const id = 'files-export-1';
    expect(mapNativeGuestExportResponse({requestId: id, status: 'error', errorCode: 'too_large'}, id)).toEqual({kind: 'error', errorCode: 'too_large'});
    expect(mapNativeGuestExportResponse({requestId: id, status: 'error', errorCode: 'permission_denied'}, id)).toEqual({kind: 'error', errorCode: 'permission_denied'});
    expect(mapNativeGuestExportResponse({requestId: id, status: 'error', errorCode: 'bogus'}, id)).toEqual({kind: 'error', errorCode: 'invalid_output'});
    expect(mapNativeGuestExportResponse({requestId: 'other', status: 'success'}, id)).toEqual({kind: 'error', errorCode: 'invalid_output'});
    expect(mapNativeGuestExportResponse({requestId: id, status: 'success', destination: '', fileCount: 1, byteCount: 1, skippedCount: 0}, id)).toEqual({kind: 'error', errorCode: 'invalid_output'});
    expect(mapNativeGuestExportResponse({requestId: id, status: 'success', destination: 'd', fileCount: -1, byteCount: 1, skippedCount: 0}, id)).toEqual({kind: 'error', errorCode: 'invalid_output'});
  });
});

describe('file explorer helpers and native bridges', () => {
  test('sorts directories first, then alphabetically by name', () => {
    const entries = [
      {name: 'z.txt', kind: 'file' as const, sizeBytes: 50, lastModifiedMs: 100},
      {name: 'b-dir', kind: 'directory' as const, sizeBytes: 0, lastModifiedMs: 50},
      {name: 'A.txt', kind: 'file' as const, sizeBytes: 200, lastModifiedMs: 300},
      {name: 'a-dir', kind: 'directory' as const, sizeBytes: 0, lastModifiedMs: 200},
    ];
    expect(sortGuestEntries(entries).map(e => e.name)).toEqual(['a-dir', 'b-dir', 'A.txt', 'z.txt']);
  });

  test('caches directory listings with LRU eviction and prefix invalidation', () => {
    const cache = new GuestDirectoryCache(2);
    const sample = {entries: [], truncated: false, hiddenInvalidNameCount: 0, fetchedAtMs: 1};
    cache.set('home', [], sample);
    cache.set('home', ['a'], sample);
    cache.set('home', ['a', 'b'], sample);
    expect(cache.get('home', [])).toBeUndefined();
    expect(cache.get('home', ['a'])).toBeDefined();
    expect(cache.get('home', ['a', 'b'])).toBeDefined();
    cache.invalidatePrefix('home', ['a']);
    expect(cache.get('home', ['a'])).toBeUndefined();
    expect(cache.get('home', ['a', 'b'])).toBeUndefined();
  });

  test('recognizes previewable image extensions and builds safe open-in-folder commands', () => {
    expect(isPreviewableImageName('shot.PNG')).toBe(true);
    expect(isPreviewableImageName('notes.md')).toBe(false);
    expect(isPreviewableImageName('.png')).toBe(false);
    expect(buildGuestShellPath('workspace', ['projects', "my'app"])).toBe("'/workspace'/'projects'/'my'\\''app'");
    const cmd = buildOpenInFolderCommand('workspace', ['projects', "my'app"], 'claude');
    expect(cmd).toContain(shellQuoteForOuterCommand("my'app"));
    expect(cmd).toContain('claude');
  });

  test('calls native image preview, share, clipboard, and folder/file mutation bridges safely', async () => {
    const runtime = {
      readGuestFile: jest.fn(async (req: {requestId: string}) => ({
        requestId: req.requestId,
        status: 'success',
        fileUri: 'file:///data/user/0/app/files/photo.png',
        sizeBytes: 1234,
      })),
      shareGuestFile: jest.fn(async (req: {requestId: string}) => ({requestId: req.requestId, status: 'success', name: 'a.txt', byteCount: 3})),
      createGuestEntry: jest.fn(async (req: {requestId: string; name: string}) => ({requestId: req.requestId, status: 'success', name: req.name, byteCount: 0})),
      renameGuestEntry: jest.fn(async (req: {requestId: string; newName: string}) => ({requestId: req.requestId, status: 'success', name: req.newName})),
      deleteGuestEntry: jest.fn(async (req: {requestId: string}) => ({requestId: req.requestId, status: 'success', name: 'b.txt'})),
      importGuestFiles: jest.fn(async (req: {requestId: string}) => ({requestId: req.requestId, status: 'success', importedNames: ['in.txt'], byteCount: 5, skippedCount: 0})),
      writeClipboardText: jest.fn(async () => true),
    } as never;

    await expect(readGuestImageFile('workspace', ['photo.png'], runtime)).resolves.toEqual({
      kind: 'success',
      fileUri: 'file:///data/user/0/app/files/photo.png',
      sizeBytes: 1234,
    });
    await expect(shareGuestFile('workspace', ['a.txt'], runtime)).resolves.toEqual({kind: 'success', name: 'a.txt', byteCount: 3});
    await expect(createGuestEntry('workspace', [], 'docs', runtime)).resolves.toEqual({kind: 'success', name: 'docs', byteCount: 0});
    await expect(renameGuestEntry('workspace', ['a.txt'], 'b.txt', runtime)).resolves.toEqual({kind: 'success', name: 'b.txt'});
    await expect(deleteGuestEntry('workspace', ['b.txt'], runtime)).resolves.toEqual({kind: 'success', name: 'b.txt'});
    await expect(importGuestFiles('workspace', [], runtime)).resolves.toEqual({
      kind: 'success',
      importedNames: ['in.txt'],
      byteCount: 5,
      skippedCount: 0,
    });
    await expect(copyTextToClipboard('/workspace', runtime)).resolves.toBe(true);
  });
});
