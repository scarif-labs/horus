import React from 'react';
import {BackHandler} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {FileExplorerScreen, type FileExplorerLocation} from '../src/ui/FileExplorerScreen';
import {
  cancelGuestExport,
  copyTextToClipboard,
  createGuestEntry,
  deleteGuestEntry,
  exportGuestDirectory,
  GUEST_FILE_PREVIEW_MAX_BYTES,
  importGuestFiles,
  listGuestDirectory,
  readGuestExportProgress,
  readGuestImageFile,
  readGuestTextFile,
  renameGuestEntry,
  shareGuestFile,
} from '../src/files/fileExplorer';

jest.mock('../src/files/fileExplorer', () => {
  const actual = jest.requireActual('../src/files/fileExplorer');
  return {
    ...actual,
    listGuestDirectory: jest.fn(async (root: string, path: readonly string[]) => {
      if (root === 'workspace' && path.length === 1 && path[0] === 'projects') {
        return {
          kind: 'success',
          entries: [
            {name: 'horus-app', kind: 'directory', sizeBytes: 0, lastModifiedMs: 1_700_000_000_000},
            {name: '.env', kind: 'file', sizeBytes: 8, lastModifiedMs: 1_700_000_000_000},
            {name: 'readme.md', kind: 'file', sizeBytes: 12, lastModifiedMs: 1_700_000_000_000},
            {name: 'private-link', kind: 'symlink', sizeBytes: 0, symlinkTarget: '/etc/passwd'},
          ],
          truncated: false,
          hiddenInvalidNameCount: 0,
        };
      }
      if (root === 'workspace' && path.length === 2 && path[0] === 'projects' && path[1] === 'horus-app') {
        return {
          kind: 'success',
          entries: [
            {name: 'source.ts', kind: 'file', sizeBytes: 18, lastModifiedMs: 1_700_000_000_000},
            {name: 'report.pdf', kind: 'file', sizeBytes: 4096, lastModifiedMs: 1_700_000_000_000},
            {name: 'photo.png', kind: 'file', sizeBytes: 2048, lastModifiedMs: 1_700_000_000_000},
          ],
          truncated: false,
          hiddenInvalidNameCount: 0,
        };
      }
      return {
        kind: 'success',
        entries: [{name: 'notes.txt', kind: 'file', sizeBytes: 5, lastModifiedMs: 1_700_000_000_000}],
        truncated: false,
        hiddenInvalidNameCount: 0,
      };
    }),
    readGuestTextFile: jest.fn(async () => ({
      kind: 'success',
      content: 'hello files',
      sizeBytes: 11,
      offset: 0,
      nextOffset: 11,
      hasMore: false,
    })),
    readGuestImageFile: jest.fn(async () => ({
      kind: 'success',
      fileUri: 'file:///tmp/photo.png',
      sizeBytes: 2048,
    })),
    exportGuestDirectory: jest.fn(async () => ({
      kind: 'success',
      destination: 'Download/Horus/horus-app-20261217-120000.zip',
      fileCount: 2,
      byteCount: 2048,
      skippedCount: 1,
    })),
    readGuestExportProgress: jest.fn(async () => ({status: 'idle'})),
    cancelGuestExport: jest.fn(async () => true),
    shareGuestFile: jest.fn(async () => ({kind: 'success', name: 'source.ts', byteCount: 18})),
    createGuestEntry: jest.fn(async (_r: string, _p: readonly string[], name: string) => ({kind: 'success', name, byteCount: 0})),
    renameGuestEntry: jest.fn(async (_r: string, _p: readonly string[], newName: string) => ({kind: 'success', name: newName})),
    deleteGuestEntry: jest.fn(async (_r: string, path: readonly string[]) => ({kind: 'success', name: path[path.length - 1]})),
    importGuestFiles: jest.fn(async () => ({kind: 'success', importedNames: ['report.pdf'], byteCount: 4096, skippedCount: 0})),
    copyTextToClipboard: jest.fn(async () => true),
  };
});

async function flush(turns = 8): Promise<void> {
  for (let index = 0; index < turns; index += 1) await Promise.resolve();
}

describe('FileExplorerScreen (Option B: Quick Look first)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(async () => {
    await jest.runAllTimersAsync();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('starts in Projects with dotfiles collapsed, navigates via rows and path popup, and reports live subtitle', async () => {
    const locations: FileExplorerLocation[] = [];
    const subtitles: string[] = [];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen
          onBack={() => undefined}
          onLocationChange={loc => locations.push(loc)}
          onSubtitleChange={sub => subtitles.push(sub)}
        />,
      );
      await flush();
    });

    expect(listGuestDirectory).toHaveBeenCalledWith('workspace', ['projects']);
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('/workspace/projects');
    expect(subtitles.at(-1)).toBe('Projects');
    expect(locations.at(-1)).toEqual({root: 'workspace', path: ['projects']});
    expect(renderer.root.findByProps({testID: 'file-entry-symlink'}).props.accessibilityState.disabled).toBe(true);

    // Dotfiles are collapsed by default under the hidden-items row.
    const countFileRows = () =>
      new Set(
        renderer.root
          .findAll(node => node.props.testID === 'file-entry-file' && typeof node.props.accessibilityLabel === 'string')
          .map(node => node.props.accessibilityLabel),
      ).size;

    expect(countFileRows()).toBe(1);
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-hidden-group'}).props.onPress();
    });
    expect(countFileRows()).toBe(2);

    // Enter subfolder horus-app (resets hidden-items toggle).
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-entry-directory'}).props.onPress();
      await flush();
    });
    expect(listGuestDirectory).toHaveBeenLastCalledWith('workspace', ['projects', 'horus-app']);
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('/workspace/projects/horus-app');
    expect(subtitles.at(-1)).toBe('horus-app');

    // Open source.ts in Quick Look — code files get automatic line numbers.
    const sourceRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('source.ts'),
    )[0];
    await ReactTestRenderer.act(async () => {
      sourceRow.props.onPress();
      await flush();
    });
    expect(readGuestTextFile).toHaveBeenCalledWith('workspace', ['projects', 'horus-app', 'source.ts']);
    expect(renderer.root.findByProps({testID: 'file-preview-content'}).props.children).toBe(' 1 │ hello files');
    expect(subtitles.at(-1)).toBe('source.ts');

    // Close preview and jump to Home via the path popup.
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-back'}).props.onPress();
    });
    expect(subtitles.at(-1)).toBe('horus-app');

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-location-button'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-root-home'}).props.onPress();
      await flush();
    });
    expect(listGuestDirectory).toHaveBeenLastCalledWith('home', []);
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('~');
    expect(subtitles.at(-1)).toBe('Home');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('falls back to Home when the default Projects folder does not exist yet', async () => {
    jest.mocked(listGuestDirectory)
      .mockResolvedValueOnce({kind: 'error', errorCode: 'not_found'})
      .mockResolvedValueOnce({
        kind: 'success',
        entries: [{name: 'welcome.txt', kind: 'file', sizeBytes: 4}],
        truncated: false,
        hiddenInvalidNameCount: 0,
      });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<FileExplorerScreen onBack={() => undefined} />);
      await flush(12);
    });

    expect(listGuestDirectory).toHaveBeenNthCalledWith(1, 'workspace', ['projects']);
    expect(listGuestDirectory).toHaveBeenNthCalledWith(2, 'home', []);
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('~');
    expect(renderer.root.findAll(node => node.props.testID === 'file-explorer-error')).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('shows error and Try again in subfolders as well as roots', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<FileExplorerScreen onBack={() => undefined} />);
      await flush();
    });

    jest.mocked(listGuestDirectory)
      .mockResolvedValueOnce({kind: 'error', errorCode: 'command_failed'})
      .mockResolvedValueOnce({
        kind: 'success',
        entries: [{name: 'recovered.ts', kind: 'file', sizeBytes: 4}],
        truncated: false,
        hiddenInvalidNameCount: 0,
      });

    // Navigate into subfolder horus-app and fail: error & retry button must be visible.
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-entry-directory'}).props.onPress();
      await flush();
    });
    expect(renderer.root.findByProps({testID: 'file-explorer-error'}).props.children)
      .toBe("Couldn't open this folder. Try again.");

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-refresh'}).props.onPress();
      await flush();
    });
    expect(renderer.root.findAll(node => node.props.testID === 'file-explorer-error')).toHaveLength(0);
    expect(renderer.root.findByProps({testID: 'file-entry-file'})).toBeTruthy();

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('shows a file card with Share and Save to Downloads for binary/PDF files instead of a dead end', async () => {
    jest.mocked(readGuestTextFile).mockResolvedValueOnce({kind: 'error', errorCode: 'binary_or_invalid_text'});

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen
          initialLocation={{root: 'workspace', path: ['projects', 'horus-app']}}
          onBack={() => undefined}
        />,
      );
      await flush();
    });

    const pdfRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('report.pdf'),
    )[0];
    await ReactTestRenderer.act(async () => {
      pdfRow.props.onPress();
      await flush();
    });

    expect(renderer.root.findByProps({testID: 'file-preview-unsupported'})).toBeTruthy();
    expect(renderer.root.findByProps({testID: 'file-preview-share'}).props.accessibilityState.disabled).toBe(false);
    expect(renderer.root.findByProps({testID: 'file-preview-download'}).props.accessibilityState.disabled).toBe(false);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-share'}).props.onPress();
      await flush(4);
    });
    expect(shareGuestFile).toHaveBeenCalledWith('workspace', ['projects', 'horus-app', 'report.pdf']);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-download'}).props.onPress();
      await flush(4);
    });
    expect(exportGuestDirectory).toHaveBeenCalledWith('workspace', ['projects', 'horus-app', 'report.pdf'], {format: 'file'});

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('renders image previews and reports file-read errors without blaming the folder', async () => {
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen
          initialLocation={{root: 'workspace', path: ['projects', 'horus-app']}}
          onBack={() => undefined}
        />,
      );
      await flush();
    });

    const photoRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('photo.png'),
    )[0];
    await ReactTestRenderer.act(async () => {
      photoRow.props.onPress();
      await flush();
    });
    expect(readGuestImageFile).toHaveBeenCalledWith('workspace', ['projects', 'horus-app', 'photo.png']);
    expect(renderer.root.findByProps({testID: 'file-preview-image'}).props.source).toEqual({uri: 'file:///tmp/photo.png'});

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-back'}).props.onPress();
    });

    jest.mocked(readGuestTextFile).mockResolvedValueOnce({kind: 'error', errorCode: 'command_failed'});
    const sourceRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('source.ts'),
    )[0];
    await ReactTestRenderer.act(async () => {
      sourceRow.props.onPress();
      await flush();
    });
    expect(renderer.root.findByProps({testID: 'file-preview-error'}).props.children)
      .toBe("Couldn't open this file. Check that you have permission to read it.");

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('paginates large text on scroll and caps at 512 KB with a clear footer notice', async () => {
    jest.mocked(readGuestTextFile)
      .mockResolvedValueOnce({
        kind: 'success',
        content: 'chunk1\n',
        sizeBytes: GUEST_FILE_PREVIEW_MAX_BYTES + 1024,
        offset: 0,
        nextOffset: GUEST_FILE_PREVIEW_MAX_BYTES - 10,
        hasMore: true,
      })
      .mockResolvedValueOnce({
        kind: 'success',
        content: 'chunk2',
        sizeBytes: GUEST_FILE_PREVIEW_MAX_BYTES + 1024,
        offset: GUEST_FILE_PREVIEW_MAX_BYTES - 10,
        nextOffset: GUEST_FILE_PREVIEW_MAX_BYTES,
        hasMore: true,
      });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen
          initialLocation={{root: 'workspace', path: ['projects']}}
          onBack={() => undefined}
        />,
      );
      await flush();
    });

    const readmeRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('readme.md'),
    )[0];
    await ReactTestRenderer.act(async () => {
      readmeRow.props.onPress();
      await flush();
    });

    // Trigger scroll pagination
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-content'}).props.onEndReached();
      await flush();
    });
    expect(readGuestTextFile).toHaveBeenLastCalledWith(
      'workspace',
      ['projects', 'readme.md'],
      {offset: GUEST_FILE_PREVIEW_MAX_BYTES - 10, maxBytes: 10},
    );
    expect(renderer.root.findByProps({testID: 'file-preview-truncated'})).toBeTruthy();

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('runs folder actions, omits Rename/Delete at Location roots, and renders dialog errors inline', async () => {
    const onOpenInTerminal = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen onBack={() => undefined} onOpenInTerminal={onOpenInTerminal} />,
      );
      await flush();
    });

    // At Location root (Projects), Rename/Delete this folder are omitted.
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-folder-menu'}).props.onPress();
    });
    expect(renderer.root.findAll(node => node.props.testID === 'file-action-rename')).toHaveLength(0);
    expect(renderer.root.findAll(node => node.props.testID === 'file-action-delete')).toHaveLength(0);

    // Open here in Claude
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-open-terminal-claude'}).props.onPress();
    });
    expect(onOpenInTerminal).toHaveBeenCalledWith({root: 'workspace', path: ['projects'], target: 'claude'});

    // Import files via primary bottom button
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-import'}).props.onPress();
      await flush();
    });
    expect(importGuestFiles).toHaveBeenCalledWith('workspace', ['projects']);

    // New folder error is shown INSIDE the dialog (never behind backdrop)
    jest.mocked(createGuestEntry).mockResolvedValueOnce({kind: 'error', errorCode: 'already_exists'});
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-folder-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-new-folder'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-create-input'}).props.onChangeText('horus-app');
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-create-submit'}).props.onPress();
      await flush();
    });
    expect(renderer.root.findAllByProps({testID: 'file-create-panel'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'dialog-error'}).props.children)
      .toBe('An item with that name is already here.');

    // Changing text clears the error and succeeds
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-create-input'}).props.onChangeText('notes');
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-create-submit'}).props.onPress();
      await flush();
    });
    expect(createGuestEntry).toHaveBeenLastCalledWith('workspace', ['projects'], 'notes');

    // Enter subfolder horus-app: Rename & Delete this folder ARE shown, plus .zip export
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-entry-directory'}).props.onPress();
      await flush();
    });

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-folder-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-export'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-export-cancel'}).props.onPress();
    });
    expect(exportGuestDirectory).not.toHaveBeenCalled();

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-folder-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-export'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-export-run'}).props.onPress();
      await flush();
    });
    expect(exportGuestDirectory).toHaveBeenCalledWith('workspace', ['projects', 'horus-app'], {format: 'zip'});
    expect(renderer.root.findByProps({testID: 'file-export-result'}).props.children)
      .toContain('Download/Horus/horus-app-20261217-120000.zip');

    // Delete current folder moves back up to parent
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-folder-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-delete'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-delete-confirm'}).props.onPress();
      await flush();
    });
    expect(deleteGuestEntry).toHaveBeenCalledWith('workspace', ['projects', 'horus-app']);
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('/workspace/projects');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('runs file actions from Quick Look menu: Copy path, Copy text, Open folder in Terminal, Rename, Delete', async () => {
    const onOpenInTerminal = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen
          initialLocation={{root: 'workspace', path: ['projects']}}
          onBack={() => undefined}
          onOpenInTerminal={onOpenInTerminal}
        />,
      );
      await flush();
    });

    const readmeRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('readme.md'),
    )[0];
    await ReactTestRenderer.act(async () => {
      readmeRow.props.onPress();
      await flush();
    });

    // Copy path
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-copy-path'}).props.onPress();
      await flush(4);
    });
    expect(copyTextToClipboard).toHaveBeenCalledWith('/workspace/projects/readme.md');

    // Copy text
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-copy-text'}).props.onPress();
      await flush(4);
    });
    expect(copyTextToClipboard).toHaveBeenLastCalledWith('hello files');

    // Open folder in Terminal
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-open-terminal'}).props.onPress();
    });
    expect(onOpenInTerminal).toHaveBeenCalledWith({root: 'workspace', path: ['projects'], target: 'shell'});

    // Rename file
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-rename'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-rename-input'}).props.onChangeText('README.md');
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-rename-submit'}).props.onPress();
      await flush();
    });
    expect(renameGuestEntry).toHaveBeenCalledWith('workspace', ['projects', 'readme.md'], 'README.md');

    // Delete file closes preview
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-preview-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-action-delete'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-delete-confirm'}).props.onPress();
      await flush();
    });
    expect(deleteGuestEntry).toHaveBeenCalledWith('workspace', ['projects', 'README.md']);
    expect(renderer.root.findAll(node => node.props.testID === 'file-preview-pane')).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });

  test('routes Android Back through sheet, preview, parent folder, and window close and cleans up listener', async () => {
    const onBack = jest.fn();
    const subscriptions: Array<{handler: Parameters<typeof BackHandler.addEventListener>[1]; remove: jest.Mock}> = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_eventName, handler) => {
      const remove = jest.fn();
      subscriptions.push({handler, remove});
      return {remove};
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen initialLocation={{root: 'home', path: []}} onBack={onBack} />,
      );
      await flush();
    });

    // Open location sheet, Back closes it
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-location-button'}).props.onPress();
    });
    expect(renderer.root.findAllByProps({testID: 'file-location-sheet'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      expect(subscriptions.at(-1)?.handler({} as never)).toBe(true);
    });
    expect(renderer.root.findAll(node => node.props.testID === 'file-location-sheet')).toHaveLength(0);

    // Navigate to Projects (/workspace/projects) -> Back goes up to /workspace -> Back closes window
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-location-button'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'file-location-projects'}).props.onPress();
      await flush();
    });
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('/workspace/projects');

    // Open readme.md -> Back closes Quick Look
    const readmeRow = renderer.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('readme.md'),
    )[0];
    await ReactTestRenderer.act(async () => {
      readmeRow.props.onPress();
      await flush();
    });
    await ReactTestRenderer.act(async () => {
      expect(subscriptions.at(-1)?.handler({} as never)).toBe(true);
    });
    expect(renderer.root.findAll(node => node.props.testID === 'file-preview-pane')).toHaveLength(0);

    // Back from /workspace/projects -> /workspace
    await ReactTestRenderer.act(async () => {
      expect(subscriptions.at(-1)?.handler({} as never)).toBe(true);
      await flush();
    });
    expect(renderer.root.findByProps({testID: 'file-current-path'}).props.children).toBe('/workspace');

    // Back from /workspace -> onBack()
    await ReactTestRenderer.act(async () => {
      expect(subscriptions.at(-1)?.handler({} as never)).toBe(true);
    });
    expect(onBack).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
    expect(subscriptions.every(subscription => subscription.remove.mock.calls.length > 0)).toBe(true);
  });

  test('keeps export progress visible during preview, allows Stop, and auto-dismisses toasts', async () => {
    let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
    let resolveExport!: (value: Awaited<ReturnType<typeof exportGuestDirectory>>) => void;
    jest.mocked(exportGuestDirectory).mockImplementationOnce(
      () => new Promise(resolve => { resolveExport = resolve; }),
    );
    jest.mocked(readGuestExportProgress).mockResolvedValue({
      status: 'working',
      phase: 'zipping',
      scannedFiles: 10,
      copiedFiles: 4,
      totalFiles: 10,
      copiedBytes: 512,
      totalBytes: 1024,
    });

    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen initialLocation={{root: 'workspace', path: ['projects']}} onBack={() => undefined} />,
      );
      await flush();
    });

    // Start .zip export
    await ReactTestRenderer.act(async () => {
      renderer?.root.findByProps({testID: 'file-folder-menu'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer?.root.findByProps({testID: 'file-export'}).props.onPress();
    });
    await ReactTestRenderer.act(async () => {
      renderer?.root.findByProps({testID: 'file-export-run'}).props.onPress();
      await flush(4);
    });

    // Open a file in Quick Look while export is running — progress banner must remain visible!
    const readmeRow = renderer!.root.findAll(
      node => node.props.testID === 'file-entry-file' && node.props.accessibilityLabel?.includes('readme.md'),
    )[0];
    await ReactTestRenderer.act(async () => {
      readmeRow.props.onPress();
      await flush();
    });
    expect(renderer?.root.findByProps({testID: 'file-export-progress'})).toBeTruthy();

    await ReactTestRenderer.act(async () => {
      renderer?.root.findByProps({testID: 'file-export-stop'}).props.onPress();
      await flush(2);
    });
    expect(cancelGuestExport).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      resolveExport({
        kind: 'success',
        destination: 'Download/Horus/projects.zip',
        fileCount: 2,
        byteCount: 1024,
        skippedCount: 0,
      });
      await flush(4);
    });
    expect(renderer?.root.findByProps({testID: 'file-export-result'})).toBeTruthy();

    // Result toast auto-dismisses after timeout
    await ReactTestRenderer.act(async () => {
      await jest.advanceTimersByTimeAsync(6_500);
    });
    expect(renderer?.root.findAll(node => node.props.testID === 'file-export-result')).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      renderer?.unmount();
      await flush(2);
    });
  });

  test('shows when entries have non-UTF-8 names it cannot safely represent', async () => {
    jest.mocked(listGuestDirectory).mockResolvedValueOnce({
      kind: 'success',
      entries: [{name: 'readme.md', kind: 'file', sizeBytes: 12}],
      truncated: false,
      hiddenInvalidNameCount: 1,
    });

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <FileExplorerScreen initialLocation={{root: 'home', path: []}} onBack={() => undefined} />,
      );
      await flush();
    });

    expect(renderer.root.findByProps({testID: 'file-hidden-invalid-names'}).props.children)
      .toBe('1 entry with a non-UTF-8 name is hidden.');

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
      await flush(2);
    });
  });
});
