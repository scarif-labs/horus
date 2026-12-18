import React from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {
  cancelGuestExport,
  copyTextToClipboard,
  createGuestEntry,
  deleteGuestEntry,
  exportGuestDirectory,
  GUEST_FILE_EXPORT_MAX_FILES,
  GUEST_FILE_LIST_LIMIT,
  GUEST_FILE_PREVIEW_MAX_BYTES,
  GuestDirectoryCache,
  importGuestFiles,
  isPreviewableImageName,
  listGuestDirectory,
  readGuestExportProgress,
  readGuestImageFile,
  readGuestTextFile,
  renameGuestEntry,
  shareGuestFile,
  sortGuestEntries,
  type GuestExportProgress,
  type GuestExportResult,
  type GuestFileEntry,
  type GuestFilePath,
  type GuestFileRoot,
} from '../files/fileExplorer';
import {ScreenShell} from '../screen/ScreenShell';
import {HARNESS_LOGO_SOURCES} from '../terminal/harnessLogos';
import {ActionSheet, type ActionSheetItem, type ActionSheetSection} from './ActionSheet';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {ConfirmDialog, NameDialog} from './Dialogs';
import {EntryIcon} from './EntryIcon';
import {
  FilePreviewPane,
  fileTypeLabelForName,
  type QuickLookUnsupportedReason,
} from './FilePreviewPane';
import {InteractivePressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';
import {useHardwareBack} from './useHardwareBack';

export type FileExplorerLocation = Readonly<{
  root: GuestFileRoot;
  path: GuestFilePath;
}>;

export type OpenFolderInTerminalRequest = Readonly<{
  root: GuestFileRoot;
  path: GuestFilePath;
  target: 'shell' | 'claude' | 'codex' | 'opencode';
}>;

export type FileExplorerScreenProps = Readonly<{
  onBack: () => void;
  onOpenInTerminal?: (request: OpenFolderInTerminalRequest) => void;
  initialLocation?: FileExplorerLocation;
  onLocationChange?: (location: FileExplorerLocation) => void;
  onSubtitleChange?: (subtitle: string) => void;
}>;

const DEFAULT_PROJECTS_LOCATION: FileExplorerLocation = {
  root: 'workspace',
  path: ['projects'],
};

const NOTICE_TIMEOUT_MS = 3_500;
const EXPORT_RESULT_TIMEOUT_MS = 6_000;

type EntryRowItem = Readonly<{
  rowKind: 'entry';
  entry: GuestFileEntry;
  isFirstInCard: boolean;
  isLastInCard: boolean;
  showTopDivider: boolean;
}>;

type HiddenToggleRowItem = Readonly<{
  rowKind: 'hidden-toggle';
  count: number;
  expanded: boolean;
  hasVisibleAbove: boolean;
}>;

type ListRowItem = EntryRowItem | HiddenToggleRowItem;

type ActiveSheet = 'locations' | 'folder-menu' | 'preview-menu';
type ActiveDialog = 'create-folder' | 'rename-folder' | 'rename-file' | 'delete-folder' | 'delete-file' | 'export-zip';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function formatShortAge(timestampMs?: number): string | undefined {
  if (timestampMs === undefined || timestampMs <= 0) return undefined;
  const diffSec = Math.floor((Date.now() - timestampMs) / 1000);
  if (diffSec < 60) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h`;
  if (diffSec < 86_400 * 14) return `${Math.floor(diffSec / 86_400)}d`;
  const date = new Date(timestampMs);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[date.getMonth()]} ${date.getDate()}`;
}

function pathLabel(root: GuestFileRoot, path: GuestFilePath): string {
  const rootLabel = root === 'home' ? '~' : '/workspace';
  return path.length === 0 ? rootLabel : `${rootLabel}/${path.join('/')}`;
}

export function locationDisplayName(root: GuestFileRoot, path: GuestFilePath): string {
  if (root === 'workspace' && path.length === 1 && path[0] === 'projects') return 'Projects';
  if (path.length === 0) return root === 'home' ? 'Home' : 'Workspace';
  return path[path.length - 1];
}

function isLocationRoot(root: GuestFileRoot, path: GuestFilePath): boolean {
  if (path.length === 0) return true;
  return root === 'workspace' && path.length === 1 && path[0] === 'projects';
}

function filenameStemEnd(name: string, isFile: boolean): number {
  if (!isFile) return name.length;
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? dot : name.length;
}

function errorMessage(code: string, target: 'folder' | 'file' = 'folder'): string {
  if (code === 'not_found') {
    return target === 'file' ? "That file isn't here anymore." : "That folder isn't here anymore.";
  }
  if (code === 'already_exists') return 'An item with that name is already here.';
  if (code === 'invalid_path') return "That name or path can't be used.";
  if (code === 'too_large') return 'This file is too big to open here.';
  if (code === 'unsupported') return "This action isn't available on this device.";
  if (code === 'command_failed') {
    return target === 'file'
      ? "Couldn't open this file. Check that you have permission to read it."
      : "Couldn't open this folder. Try again.";
  }
  if (code === 'invalid_output') return "Couldn't read this folder. Try again.";
  return target === 'file' ? "Couldn't open this file. Try again." : "Couldn't load this folder. Try again.";
}

function exportMessage(result: GuestExportResult): string {
  if (result.kind === 'success') {
    const files = result.fileCount === 1 ? '1 file' : `${result.fileCount} files`;
    const skipped = result.skippedCount === 0
      ? ''
      : ` (${result.skippedCount} skipped)`;
    return `Saved ${files} (${formatSize(result.byteCount)}) to ${result.destination}${skipped}.`;
  }
  const code = result.errorCode;
  if (code === 'cancelled') return 'Download stopped.';
  if (code === 'permission_denied') return 'Storage permission is needed to save to Downloads.';
  if (code === 'too_large') {
    return `This folder is too large to download (over ${GUEST_FILE_EXPORT_MAX_FILES.toLocaleString('en-US')} files or 2 GB).`;
  }
  if (code === 'busy') return 'Another download is still running. Try again when it finishes.';
  if (code === 'unsupported') return "Saving to Downloads isn't available on this device.";
  if (code === 'not_found') return "That folder isn't here anymore.";
  return "Couldn't save to Downloads.";
}

type FileRowProps = Readonly<{
  entry: GuestFileEntry;
  isFirstInCard: boolean;
  isLastInCard: boolean;
  showTopDivider: boolean;
  onOpen: (entry: GuestFileEntry) => void;
}>;

const FileRow = React.memo(({
  entry,
  isFirstInCard,
  isLastInCard,
  showTopDivider,
  onOpen,
}: FileRowProps): React.JSX.Element => {
  const theme = useTheme();
  const isOpenable = entry.kind === 'directory' || entry.kind === 'file';
  const age = formatShortAge(entry.lastModifiedMs);
  const fileMeta = entry.kind === 'file'
    ? [formatSize(entry.sizeBytes), age].filter((part): part is string => part !== undefined).join(' · ')
    : entry.kind === 'symlink'
      ? entry.symlinkTarget !== undefined ? `→ ${entry.symlinkTarget}` : 'Link'
      : entry.kind === 'other'
        ? 'Special'
        : undefined;

  return (
    <View
      style={[
        styles.cardRowSlice,
        {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
        isFirstInCard && styles.cardRowFirst,
        isLastInCard && styles.cardRowLast,
      ]}>
      {showTopDivider ? (
        <View style={[styles.insetDivider, {backgroundColor: theme.borderSoft}]} />
      ) : null}
      <InteractivePressable
        accessibilityLabel={`${entry.kind === 'directory' ? 'Folder' : entry.kind}, ${entry.name}${entry.kind === 'file' ? `, ${formatSize(entry.sizeBytes)}` : ''}`}
        accessibilityRole="button"
        accessibilityState={{disabled: !isOpenable}}
        disabled={!isOpenable}
        onPress={() => onOpen(entry)}
        style={[styles.row, !isOpenable && styles.rowDisabled]}
        testID={`file-entry-${entry.kind}`}>
        <View
          style={[
            styles.iconWell,
            {
              backgroundColor:
                entry.kind === 'directory' ? theme.accentDim : theme.inset,
            },
          ]}>
          {entry.kind === 'directory' ? (
            <EntryIcon
              kind="folder"
              size={15}
              style={styles.iconWellGlyph}
              tint={theme.accent}
            />
          ) : entry.kind === 'file' ? (
            <EntryIcon
              kind="file"
              size={15}
              style={styles.iconWellGlyph}
              tint={theme.muted}
            />
          ) : (
            <Text style={[styles.rowGlyph, {color: theme.subdued}]}>
              {entry.kind === 'symlink' ? '↗' : '—'}
            </Text>
          )}
        </View>
        <Text numberOfLines={1} style={[styles.rowName, {color: theme.ink}]}>
          {entry.name}
        </Text>
        {entry.kind === 'directory' ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[styles.rowChevron, {borderColor: theme.subdued}]}
          />
        ) : fileMeta !== undefined ? (
          <Text numberOfLines={1} style={[styles.rowMeta, {color: isOpenable ? theme.muted : theme.subdued}]}>
            {fileMeta}
          </Text>
        ) : null}
      </InteractivePressable>
    </View>
  );
});

const OPEN_HERE_TARGETS = [
  {target: 'shell', label: 'Terminal'},
  {target: 'claude', label: 'Claude'},
  {target: 'codex', label: 'Codex'},
  {target: 'opencode', label: 'OpenCode'},
] as const;

export function FileExplorerScreen({
  onBack,
  onOpenInTerminal,
  initialLocation,
  onLocationChange,
  onSubtitleChange,
}: FileExplorerScreenProps): React.JSX.Element {
  const theme = useTheme();
  const startedWithImplicitDefaultRef = React.useRef(initialLocation === undefined);
  const [root, setRoot] = React.useState<GuestFileRoot>(
    initialLocation?.root ?? DEFAULT_PROJECTS_LOCATION.root,
  );
  const [path, setPath] = React.useState<GuestFilePath>(
    initialLocation?.path ?? DEFAULT_PROJECTS_LOCATION.path,
  );
  const [entries, setEntries] = React.useState<readonly GuestFileEntry[]>([]);
  const [truncated, setTruncated] = React.useState(false);
  const [totalCount, setTotalCount] = React.useState<number | undefined>();
  const [hiddenInvalidNameCount, setHiddenInvalidNameCount] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | undefined>();
  const [hiddenExpanded, setHiddenExpanded] = React.useState(false);

  // Quick Look preview state
  const [previewPath, setPreviewPath] = React.useState<GuestFilePath | undefined>();
  const [previewName, setPreviewName] = React.useState<string | undefined>();
  const [previewSize, setPreviewSize] = React.useState<number | undefined>();
  const [previewContent, setPreviewContent] = React.useState<string | undefined>();
  const [previewImageUri, setPreviewImageUri] = React.useState<string | undefined>();
  const [previewNextOffset, setPreviewNextOffset] = React.useState<number | undefined>();
  const [previewHasMore, setPreviewHasMore] = React.useState(false);
  const [previewCapped, setPreviewCapped] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewLoadingMore, setPreviewLoadingMore] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | undefined>();
  const [previewUnsupported, setPreviewUnsupported] = React.useState<QuickLookUnsupportedReason | undefined>();

  // Export progress & toast state (preserved across preview and folder navigation)
  const [exporting, setExporting] = React.useState(false);
  const [exportProgress, setExportProgress] = React.useState<GuestExportProgress>({status: 'idle'});
  const [exportResult, setExportResult] = React.useState<GuestExportResult | undefined>();
  const [notice, setNotice] = React.useState<Readonly<{text: string; isError?: boolean}> | undefined>();

  // Sheet & dialog state
  const [activeSheet, setActiveSheet] = React.useState<ActiveSheet | undefined>();
  const [activeDialog, setActiveDialog] = React.useState<ActiveDialog | undefined>();
  const [nameDraft, setNameDraft] = React.useState('');
  const [nameSelectionEnd, setNameSelectionEnd] = React.useState<number | undefined>();
  const [dialogError, setDialogError] = React.useState<string | undefined>();
  const [busyMutation, setBusyMutation] = React.useState(false);

  const mountedRef = React.useRef(true);
  const querySequenceRef = React.useRef(0);
  const previewSequenceRef = React.useRef(0);
  const cacheRef = React.useRef(new GuestDirectoryCache(32));

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      querySequenceRef.current += 1;
      previewSequenceRef.current += 1;
    };
  }, []);

  // Auto-dismiss notice toast after 3.5s
  React.useEffect(() => {
    if (notice === undefined) return undefined;
    const timer = setTimeout(() => {
      if (mountedRef.current) setNotice(undefined);
    }, NOTICE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Auto-dismiss export result toast after 6s
  React.useEffect(() => {
    if (exportResult === undefined) return undefined;
    const timer = setTimeout(() => {
      if (mountedRef.current) setExportResult(undefined);
    }, EXPORT_RESULT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [exportResult]);

  // Report location and live window titlebar subtitle to App
  React.useEffect(() => {
    onLocationChange?.({root, path});
  }, [onLocationChange, path, root]);

  const currentFolderName = locationDisplayName(root, path);

  React.useEffect(() => {
    onSubtitleChange?.(previewName ?? currentFolderName);
  }, [currentFolderName, onSubtitleChange, previewName]);

  const refresh = React.useCallback(async (
    nextRoot: GuestFileRoot,
    nextPath: GuestFilePath,
    options?: Readonly<{bypassCache?: boolean; pullRefresh?: boolean; fallbackToHomeIfMissing?: boolean}>,
  ) => {
    const sequence = ++querySequenceRef.current;
    const cached = options?.bypassCache ? undefined : cacheRef.current.get(nextRoot, nextPath);
    if (cached !== undefined) {
      setEntries(cached.entries);
      setTruncated(cached.truncated);
      setTotalCount(cached.totalCount);
      setHiddenInvalidNameCount(cached.hiddenInvalidNameCount);
      setError(undefined);
      setLoading(false);
    } else if (options?.pullRefresh) {
      setRefreshing(true);
    } else {
      setEntries([]);
      setTruncated(false);
      setTotalCount(undefined);
      setHiddenInvalidNameCount(0);
      setError(undefined);
      setLoading(true);
    }

    const result = await listGuestDirectory(nextRoot, nextPath);
    if (!mountedRef.current || sequence !== querySequenceRef.current) return;

    if (result.kind === 'success') {
      startedWithImplicitDefaultRef.current = false;
      cacheRef.current.set(nextRoot, nextPath, {
        entries: result.entries,
        truncated: result.truncated,
        hiddenInvalidNameCount: result.hiddenInvalidNameCount,
        totalCount: result.totalCount,
        fetchedAtMs: Date.now(),
      });
      setEntries(result.entries);
      setTruncated(result.truncated);
      setTotalCount(result.totalCount);
      setHiddenInvalidNameCount(result.hiddenInvalidNameCount);
      setError(undefined);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    // If the implicit default Projects folder doesn't exist yet, fall back cleanly to Home.
    if (options?.fallbackToHomeIfMissing && result.errorCode === 'not_found') {
      startedWithImplicitDefaultRef.current = false;
      setRoot('home');
      setPath([]);
      return;
    }

    if (result.errorCode !== 'cancelled') {
      startedWithImplicitDefaultRef.current = false;
      setEntries([]);
      setTruncated(false);
      setTotalCount(undefined);
      setHiddenInvalidNameCount(0);
      setError(errorMessage(result.errorCode, 'folder'));
    }
    setLoading(false);
    setRefreshing(false);
  }, []);

  React.useEffect(() => {
    const shouldFallback =
      startedWithImplicitDefaultRef.current &&
      root === DEFAULT_PROJECTS_LOCATION.root &&
      path.length === 1 &&
      path[0] === 'projects';
    setHiddenExpanded(false);
    setActiveSheet(undefined);
    setActiveDialog(undefined);
    setDialogError(undefined);
    void refresh(root, path, {fallbackToHomeIfMissing: shouldFallback});
  }, [path, refresh, root]);

  // Refetch on app foreground so agent edits show up automatically.
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active' && mountedRef.current) {
        void refresh(root, path, {bypassCache: true});
      }
    });
    return () => sub.remove();
  }, [path, refresh, root]);

  // Poll export progress while a .zip download is running.
  React.useEffect(() => {
    if (!exporting) {
      setExportProgress({status: 'idle'});
      return undefined;
    }
    let active = true;
    const poll = () => {
      void readGuestExportProgress().then(progress => {
        if (active && mountedRef.current) setExportProgress(progress);
      });
    };
    poll();
    const timer = setInterval(poll, 350);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [exporting]);

  const sortedEntries = React.useMemo(() => sortGuestEntries(entries), [entries]);
  const {visibleEntries, hiddenEntries} = React.useMemo(() => {
    const visible: GuestFileEntry[] = [];
    const hidden: GuestFileEntry[] = [];
    for (const entry of sortedEntries) {
      if (entry.name.startsWith('.')) hidden.push(entry);
      else visible.push(entry);
    }
    return {visibleEntries: visible, hiddenEntries: hidden};
  }, [sortedEntries]);

  const listRows = React.useMemo<readonly ListRowItem[]>(() => {
    const rows: ListRowItem[] = visibleEntries.map((entry, index) => ({
      rowKind: 'entry',
      entry,
      isFirstInCard: index === 0,
      isLastInCard: index === visibleEntries.length - 1,
      showTopDivider: index > 0,
    }));
    if (hiddenEntries.length > 0) {
      rows.push({
        rowKind: 'hidden-toggle',
        count: hiddenEntries.length,
        expanded: hiddenExpanded,
        hasVisibleAbove: visibleEntries.length > 0,
      });
      if (hiddenExpanded) {
        hiddenEntries.forEach((entry, index) => {
          rows.push({
            rowKind: 'entry',
            entry,
            isFirstInCard: index === 0,
            isLastInCard: index === hiddenEntries.length - 1,
            showTopDivider: index > 0,
          });
        });
      }
    }
    return rows;
  }, [hiddenEntries, hiddenExpanded, visibleEntries]);

  const resetPreview = React.useCallback(() => {
    previewSequenceRef.current += 1;
    setPreviewPath(undefined);
    setPreviewName(undefined);
    setPreviewSize(undefined);
    setPreviewContent(undefined);
    setPreviewImageUri(undefined);
    setPreviewNextOffset(undefined);
    setPreviewHasMore(false);
    setPreviewCapped(false);
    setPreviewLoading(false);
    setPreviewLoadingMore(false);
    setPreviewError(undefined);
    setPreviewUnsupported(undefined);
  }, []);

  const navigateTo = React.useCallback((nextRoot: GuestFileRoot, nextPath: GuestFilePath) => {
    startedWithImplicitDefaultRef.current = false;
    resetPreview();
    setActiveSheet(undefined);
    setActiveDialog(undefined);
    setDialogError(undefined);
    setRoot(nextRoot);
    setPath(nextPath);
  }, [resetPreview]);

  const goUp = React.useCallback(() => {
    if (path.length === 0) return;
    navigateTo(root, path.slice(0, -1));
  }, [navigateTo, path, root]);

  const loadPreview = React.useCallback(async (filePath: GuestFilePath, knownSize?: number) => {
    const name = filePath[filePath.length - 1];
    if (name === undefined) return;
    const sequence = ++previewSequenceRef.current;
    setActiveSheet(undefined);
    setActiveDialog(undefined);
    setDialogError(undefined);
    setPreviewPath(filePath);
    setPreviewName(name);
    setPreviewSize(knownSize);
    setPreviewContent(undefined);
    setPreviewImageUri(undefined);
    setPreviewNextOffset(undefined);
    setPreviewHasMore(false);
    setPreviewCapped(false);
    setPreviewError(undefined);
    setPreviewUnsupported(undefined);
    setPreviewLoading(true);

    if (isPreviewableImageName(name)) {
      const imageResult = await readGuestImageFile(root, filePath);
      if (!mountedRef.current || sequence !== previewSequenceRef.current) return;
      if (imageResult.kind === 'success') {
        setPreviewImageUri(imageResult.fileUri);
        setPreviewSize(imageResult.sizeBytes);
        setPreviewLoading(false);
        return;
      }
      if (imageResult.errorCode === 'too_large') {
        setPreviewUnsupported('too_large');
        setPreviewLoading(false);
        return;
      }
      if (imageResult.errorCode !== 'unsupported') {
        setPreviewError(errorMessage(imageResult.errorCode, 'file'));
        setPreviewLoading(false);
        return;
      }
    }

    const result = await readGuestTextFile(root, filePath);
    if (!mountedRef.current || sequence !== previewSequenceRef.current) return;
    if (result.kind === 'success') {
      const reachedCap = result.hasMore === true && (result.nextOffset ?? 0) >= GUEST_FILE_PREVIEW_MAX_BYTES;
      setPreviewContent(result.content);
      setPreviewSize(result.sizeBytes);
      setPreviewNextOffset(result.nextOffset);
      setPreviewCapped(reachedCap);
      setPreviewHasMore(result.hasMore === true && !reachedCap);
    } else if (result.errorCode === 'binary_or_invalid_text') {
      setPreviewUnsupported('binary');
    } else if (result.errorCode === 'too_large') {
      setPreviewUnsupported('too_large');
    } else {
      setPreviewError(errorMessage(result.errorCode, 'file'));
    }
    setPreviewLoading(false);
  }, [root]);

  const loadMorePreview = React.useCallback(async () => {
    if (
      previewPath === undefined ||
      previewNextOffset === undefined ||
      previewLoadingMore ||
      previewCapped
    ) {
      return;
    }
    if (previewNextOffset >= GUEST_FILE_PREVIEW_MAX_BYTES) {
      setPreviewCapped(true);
      setPreviewHasMore(false);
      return;
    }
    const sequence = previewSequenceRef.current;
    setPreviewLoadingMore(true);
    const remainingBudget = GUEST_FILE_PREVIEW_MAX_BYTES - previewNextOffset;
    const result = await readGuestTextFile(root, previewPath, {
      offset: previewNextOffset,
      maxBytes: Math.min(remainingBudget, 65_536),
    });
    if (!mountedRef.current || sequence !== previewSequenceRef.current) return;
    setPreviewLoadingMore(false);
    if (result.kind === 'success') {
      const nextOff = result.nextOffset ?? previewNextOffset;
      const reachedCap = result.hasMore === true && nextOff >= GUEST_FILE_PREVIEW_MAX_BYTES;
      setPreviewContent(current => (current ?? '') + result.content);
      setPreviewNextOffset(nextOff);
      setPreviewCapped(reachedCap);
      setPreviewHasMore(result.hasMore === true && !reachedCap);
    } else {
      setNotice({text: errorMessage(result.errorCode, 'file'), isError: true});
    }
  }, [previewCapped, previewLoadingMore, previewNextOffset, previewPath, root]);

  const openEntry = React.useCallback((entry: GuestFileEntry) => {
    if (entry.kind === 'directory') {
      navigateTo(root, [...path, entry.name]);
      return;
    }
    if (entry.kind !== 'file') return;
    void loadPreview([...path, entry.name], entry.sizeBytes);
  }, [loadPreview, navigateTo, path, root]);

  const handleCopyPath = React.useCallback(async (targetPath: GuestFilePath) => {
    setActiveSheet(undefined);
    const label = pathLabel(root, targetPath);
    const ok = await copyTextToClipboard(label);
    if (!mountedRef.current) return;
    setNotice(ok ? {text: `Copied ${label}`} : {text: "Couldn't copy to clipboard.", isError: true});
  }, [root]);

  const handleCopyPreviewText = React.useCallback(async () => {
    setActiveSheet(undefined);
    if (previewContent === undefined) return;
    const ok = await copyTextToClipboard(previewContent);
    if (!mountedRef.current) return;
    setNotice(ok ? {text: 'Copied text'} : {text: "Couldn't copy to clipboard.", isError: true});
  }, [previewContent]);

  const handleShareFile = React.useCallback(async () => {
    if (previewPath === undefined) return;
    const result = await shareGuestFile(root, previewPath);
    if (!mountedRef.current) return;
    if (result.kind === 'error') {
      setNotice({text: errorMessage(result.errorCode, 'file'), isError: true});
    }
  }, [previewPath, root]);

  const handleSaveSingleFile = React.useCallback(async () => {
    if (previewPath === undefined || busyMutation) return;
    setBusyMutation(true);
    const result = await exportGuestDirectory(root, previewPath, {format: 'file'});
    if (!mountedRef.current) return;
    setBusyMutation(false);
    setExportResult(result);
  }, [busyMutation, previewPath, root]);

  const handleExportZip = React.useCallback(async () => {
    setActiveDialog(undefined);
    setDialogError(undefined);
    setExportResult(undefined);
    setExporting(true);
    const result = await exportGuestDirectory(root, path, {format: 'zip'});
    if (!mountedRef.current) return;
    setExporting(false);
    setExportResult(result);
  }, [path, root]);

  const handleImport = React.useCallback(async () => {
    if (busyMutation) return;
    setActiveSheet(undefined);
    setBusyMutation(true);
    const result = await importGuestFiles(root, path);
    if (!mountedRef.current) return;
    setBusyMutation(false);
    if (result.kind === 'success') {
      cacheRef.current.invalidate(root, path);
      const count = result.importedNames.length;
      const skipped = result.skippedCount > 0 ? ` (${result.skippedCount} skipped)` : '';
      setNotice({text: `Added ${count} ${count === 1 ? 'file' : 'files'} (${formatSize(result.byteCount)})${skipped}.`});
      void refresh(root, path, {bypassCache: true});
    } else if (result.errorCode !== 'import_cancelled') {
      setNotice({text: errorMessage(result.errorCode, 'file'), isError: true});
    }
  }, [busyMutation, path, refresh, root]);

  const handleCreateFolder = React.useCallback(async () => {
    const trimmed = nameDraft.trim();
    if (trimmed.length === 0 || busyMutation) return;
    setBusyMutation(true);
    setDialogError(undefined);
    const result = await createGuestEntry(root, path, trimmed);
    if (!mountedRef.current) return;
    setBusyMutation(false);
    if (result.kind === 'success') {
      cacheRef.current.invalidate(root, path);
      setActiveDialog(undefined);
      setNameDraft('');
      setNotice({text: `Created ${trimmed}`});
      void refresh(root, path, {bypassCache: true});
    } else {
      setDialogError(errorMessage(result.errorCode, 'folder'));
    }
  }, [busyMutation, nameDraft, path, refresh, root]);

  const handleRenameSubmit = React.useCallback(async () => {
    const trimmed = nameDraft.trim();
    if (trimmed.length === 0 || busyMutation) return;
    const isFile = activeDialog === 'rename-file';
    const targetPath = isFile ? previewPath : path;
    if (targetPath === undefined || targetPath.length === 0) return;
    const parentPath = targetPath.slice(0, -1);

    setBusyMutation(true);
    setDialogError(undefined);
    const result = await renameGuestEntry(root, targetPath, trimmed);
    if (!mountedRef.current) return;
    setBusyMutation(false);
    if (result.kind === 'success') {
      cacheRef.current.invalidatePrefix(root, parentPath);
      setActiveDialog(undefined);
      setNameDraft('');
      setNotice({text: `Renamed to ${trimmed}`});
      if (isFile) {
        const nextFilePath = [...parentPath, trimmed];
        setPreviewPath(nextFilePath);
        setPreviewName(trimmed);
        void refresh(root, path, {bypassCache: true});
      } else {
        setPath([...parentPath, trimmed]);
      }
    } else {
      setDialogError(errorMessage(result.errorCode, isFile ? 'file' : 'folder'));
    }
  }, [activeDialog, busyMutation, nameDraft, path, previewPath, refresh, root]);

  const handleDeleteConfirm = React.useCallback(async () => {
    if (busyMutation) return;
    const isFile = activeDialog === 'delete-file';
    const targetPath = isFile ? previewPath : path;
    if (targetPath === undefined || targetPath.length === 0) return;
    const targetName = targetPath[targetPath.length - 1];
    const parentPath = targetPath.slice(0, -1);

    setBusyMutation(true);
    setDialogError(undefined);
    const result = await deleteGuestEntry(root, targetPath);
    if (!mountedRef.current) return;
    setBusyMutation(false);
    if (result.kind === 'success') {
      cacheRef.current.invalidatePrefix(root, parentPath);
      setActiveDialog(undefined);
      setNotice({text: `Deleted ${targetName}`});
      if (isFile) {
        resetPreview();
        void refresh(root, path, {bypassCache: true});
      } else {
        setPath(parentPath);
      }
    } else {
      setDialogError(errorMessage(result.errorCode, isFile ? 'file' : 'folder'));
    }
  }, [activeDialog, busyMutation, path, previewPath, refresh, resetPreview, root]);

  const handleHardwareBack = React.useCallback(() => {
    if (activeDialog !== undefined) {
      if (!busyMutation) {
        setActiveDialog(undefined);
        setDialogError(undefined);
      }
      return true;
    }
    if (activeSheet !== undefined) {
      setActiveSheet(undefined);
      return true;
    }
    if (previewName !== undefined) {
      resetPreview();
      return true;
    }
    if (path.length > 0) {
      goUp();
      return true;
    }
    onBack();
    return true;
  }, [activeDialog, activeSheet, busyMutation, goUp, onBack, path.length, previewName, resetPreview]);
  useHardwareBack(true, handleHardwareBack);

  const keyExtractor = React.useCallback((item: ListRowItem) => (
    item.rowKind === 'hidden-toggle'
      ? '__hidden_toggle__'
      : `${item.entry.kind}:${item.entry.name}`
  ), []);

  const renderListRow = React.useCallback(({item}: {item: ListRowItem}) => {
    if (item.rowKind === 'hidden-toggle') {
      return (
        <InteractivePressable
          accessibilityRole="button"
          accessibilityState={{expanded: item.expanded}}
          onPress={() => setHiddenExpanded(current => !current)}
          style={[
            styles.hiddenToggle,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            item.hasVisibleAbove && styles.hiddenToggleSpaced,
            item.expanded && styles.hiddenToggleExpanded,
          ]}
          testID="file-hidden-group">
          <View style={styles.hiddenToggleLeft}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[
                styles.hiddenChevron,
                item.expanded ? styles.hiddenChevronDown : styles.hiddenChevronRight,
                {borderColor: theme.subdued},
              ]}
            />
            <Text style={[styles.hiddenLabel, {color: theme.muted}]}>
              {`${item.count} hidden ${item.count === 1 ? 'item' : 'items'}`}
            </Text>
          </View>
          <Text style={[styles.hiddenHint, {color: theme.subdued}]}>
            {item.expanded ? 'Hide' : 'Show'}
          </Text>
        </InteractivePressable>
      );
    }
    return (
      <FileRow
        entry={item.entry}
        isFirstInCard={item.isFirstInCard}
        isLastInCard={item.isLastInCard}
        onOpen={openEntry}
        showTopDivider={item.showTopDivider}
      />
    );
  }, [openEntry, theme.borderSoft, theme.muted, theme.panelRaised, theme.subdued]);

  // Path popup sections: current folder → parents → root, then Locations.
  const locationSections = React.useMemo<readonly ActionSheetSection[]>(() => {
    const folderLeading = (
      <View style={[styles.sheetIconWell, {backgroundColor: theme.accentDim}]}>
        <EntryIcon kind="folder" size={14} style={styles.iconWellGlyph} tint={theme.accent} />
      </View>
    );
    const ancestors: ActionSheetItem[] = [];
    for (let depth = path.length; depth >= 0; depth -= 1) {
      const subPath = path.slice(0, depth);
      const isCurrent = depth === path.length;
      ancestors.push({
        id: `ancestor-${depth}`,
        label: depth === 0 ? (root === 'home' ? 'Home' : 'Workspace') : subPath[depth - 1],
        detail: depth === 0 ? (root === 'home' ? '~' : '/workspace') : undefined,
        selected: isCurrent,
        leading: folderLeading,
        onPress: () => {
          if (isCurrent) setActiveSheet(undefined);
          else navigateTo(root, subPath);
        },
        testID: `file-ancestor-${depth}`,
      });
    }

    const atProjects = root === 'workspace' && path.length === 1 && path[0] === 'projects';
    const atHome = root === 'home' && path.length === 0;
    const atWorkspace = root === 'workspace' && path.length === 0;

    const locations: ActionSheetItem[] = [
      {
        id: 'loc-projects',
        label: 'Projects',
        detail: '/workspace/projects',
        selected: atProjects,
        leading: folderLeading,
        onPress: () => navigateTo('workspace', ['projects']),
        testID: 'file-location-projects',
      },
      {
        id: 'loc-home',
        label: 'Home',
        detail: '~',
        selected: atHome,
        leading: folderLeading,
        onPress: () => navigateTo('home', []),
        testID: 'file-root-home',
      },
      {
        id: 'loc-workspace',
        label: 'Workspace',
        detail: '/workspace',
        selected: atWorkspace,
        leading: folderLeading,
        onPress: () => navigateTo('workspace', []),
        testID: 'file-root-workspace',
      },
    ];

    return [
      {id: 'ancestors', items: ancestors},
      {id: 'locations', caption: 'Locations', items: locations},
    ];
  }, [navigateTo, path, root, theme.accent, theme.accentDim]);

  // "This folder" menu sections (omits Rename/Delete at Location roots)
  const folderMenuSections = React.useMemo<readonly ActionSheetSection[]>(() => {
    const safeItems: ActionSheetItem[] = [
      {
        id: 'export-zip',
        label: 'Download as .zip…',
        disabled: exporting || loading || error !== undefined,
        onPress: () => {
          setActiveSheet(undefined);
          setDialogError(undefined);
          setActiveDialog('export-zip');
        },
        testID: 'file-export',
      },
      {
        id: 'new-folder',
        label: 'New folder…',
        disabled: loading || error !== undefined,
        onPress: () => {
          setActiveSheet(undefined);
          setNameDraft('');
          setNameSelectionEnd(undefined);
          setDialogError(undefined);
          setActiveDialog('create-folder');
        },
        testID: 'file-action-new-folder',
      },
      {
        id: 'copy-folder-path',
        label: 'Copy path',
        onPress: () => { void handleCopyPath(path); },
        testID: 'file-action-copy-path',
      },
    ];

    const sections: ActionSheetSection[] = [{id: 'folder-actions', items: safeItems}];

    if (!isLocationRoot(root, path)) {
      sections.push({
        id: 'folder-manage',
        items: [
          {
            id: 'rename-folder',
            label: 'Rename this folder…',
            onPress: () => {
              const name = path[path.length - 1] ?? '';
              setActiveSheet(undefined);
              setNameDraft(name);
              setNameSelectionEnd(name.length);
              setDialogError(undefined);
              setActiveDialog('rename-folder');
            },
            testID: 'file-action-rename',
          },
          {
            id: 'delete-folder',
            label: 'Delete this folder…',
            destructive: true,
            onPress: () => {
              setActiveSheet(undefined);
              setDialogError(undefined);
              setActiveDialog('delete-folder');
            },
            testID: 'file-action-delete',
          },
        ],
      });
    }

    return sections;
  }, [error, exporting, handleCopyPath, loading, path, root]);

  // Quick Look file ⋯ menu sections
  const previewMenuSections = React.useMemo<readonly ActionSheetSection[]>(() => {
    const safeItems: ActionSheetItem[] = [
      {
        id: 'copy-file-path',
        label: 'Copy path',
        onPress: () => {
          if (previewPath !== undefined) void handleCopyPath(previewPath);
        },
        testID: 'file-action-copy-path',
      },
    ];
    if (previewContent !== undefined) {
      safeItems.push({
        id: 'copy-file-text',
        label: 'Copy text',
        onPress: () => { void handleCopyPreviewText(); },
        testID: 'file-action-copy-text',
      });
    }
    if (onOpenInTerminal !== undefined) {
      safeItems.push({
        id: 'open-folder-terminal',
        label: 'Open folder in Terminal',
        onPress: () => {
          const parentDir = previewPath !== undefined ? previewPath.slice(0, -1) : path;
          setActiveSheet(undefined);
          onOpenInTerminal({root, path: parentDir, target: 'shell'});
        },
        testID: 'file-action-open-terminal',
      });
    }

    return [
      {id: 'file-safe', items: safeItems},
      {
        id: 'file-manage',
        items: [
          {
            id: 'rename-file',
            label: 'Rename…',
            onPress: () => {
              const name = previewName ?? '';
              setActiveSheet(undefined);
              setNameDraft(name);
              setNameSelectionEnd(filenameStemEnd(name, true));
              setDialogError(undefined);
              setActiveDialog('rename-file');
            },
            testID: 'file-action-rename',
          },
          {
            id: 'delete-file',
            label: 'Delete…',
            destructive: true,
            onPress: () => {
              setActiveSheet(undefined);
              setDialogError(undefined);
              setActiveDialog('delete-file');
            },
            testID: 'file-action-delete',
          },
        ],
      },
    ];
  }, [handleCopyPath, handleCopyPreviewText, onOpenInTerminal, path, previewContent, previewName, previewPath, root]);

  const exportProgressText = exportProgress.status === 'working'
    ? exportProgress.phase === 'scanning'
      ? `Scanning… ${exportProgress.scannedFiles} files`
      : `Zipping ${exportProgress.copiedFiles} of ${exportProgress.totalFiles}…`
    : 'Preparing .zip…';

  const previewParentName = previewPath !== undefined
    ? locationDisplayName(root, previewPath.slice(0, -1))
    : currentFolderName;

  const previewSheetSubtitle = previewName !== undefined
    ? [
        previewParentName,
        fileTypeLabelForName(previewName),
        previewSize !== undefined ? formatSize(previewSize) : undefined,
      ].filter((part): part is string => part !== undefined).join(' · ')
    : undefined;

  const deleteDialogTitle = activeDialog === 'delete-file'
    ? `Delete "${previewName ?? ''}"?`
    : `Delete folder "${currentFolderName}"?`;

  const deleteDialogBody = activeDialog === 'delete-file'
    ? "This can't be undone."
    : truncated
      ? "Everything inside it is deleted too. This can't be undone."
      : entries.length > 0
        ? `The ${entries.length} ${entries.length === 1 ? 'item' : 'items'} inside it ${entries.length === 1 ? 'is' : 'are'} deleted too. This can't be undone.`
        : "This can't be undone.";

  const canImport = !busyMutation && !loading && error === undefined;

  return (
    <ScreenShell backgroundColor={theme.windowBg} testID="file-explorer-screen">
      <View collapsable={false} style={styles.screen}>
        {previewName !== undefined ? (
          <FilePreviewPane
            busy={busyMutation}
            capped={previewCapped}
            content={previewContent}
            error={previewError}
            fileName={previewName}
            folderName={previewParentName}
            hasMore={previewHasMore}
            imageUri={previewImageUri}
            loading={previewLoading}
            loadingMore={previewLoadingMore}
            onClose={resetPreview}
            onLoadMore={() => { void loadMorePreview(); }}
            onOpenMenu={() => setActiveSheet('preview-menu')}
            onRetry={() => {
              if (previewPath !== undefined) void loadPreview(previewPath, previewSize);
            }}
            onSaveToDownloads={() => { void handleSaveSingleFile(); }}
            onShare={() => { void handleShareFile(); }}
            sizeBytes={previewSize}
            unsupportedReason={previewUnsupported}
          />
        ) : (
          <View collapsable={false} style={styles.browserBody}>
            {/* Top location bar */}
            <View
              style={[
                styles.locationBar,
                {backgroundColor: theme.surfaceStrong, borderBottomColor: theme.borderSoft},
              ]}>
              <InteractivePressable
                accessibilityLabel="Parent folder"
                accessibilityRole="button"
                accessibilityState={{disabled: path.length === 0}}
                disabled={path.length === 0}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 10}}
                onPress={goUp}
                style={[
                  styles.upButton,
                  {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft, opacity: path.length === 0 ? 0.4 : 1},
                ]}
                testID="file-parent-folder">
                <View
                  collapsable={false}
                  style={[
                    styles.upChevron,
                    {borderColor: path.length === 0 ? theme.subdued : theme.ink},
                  ]}
                />
              </InteractivePressable>
              <InteractivePressable
                accessibilityLabel={`Current folder ${currentFolderName}, ${pathLabel(root, path)}. Change location`}
                accessibilityRole="button"
                onPress={() => setActiveSheet('locations')}
                style={styles.locationButton}
                testID="file-location-button">
                <View
                  collapsable={false}
                  style={[
                    styles.locationTitlePill,
                    {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
                  ]}>
                  <Text numberOfLines={1} style={[styles.locationTitle, {color: theme.ink}]}>
                    {currentFolderName}
                  </Text>
                  <View
                    accessibilityElementsHidden
                    collapsable={false}
                    importantForAccessibility="no"
                    style={styles.locationChevronWrap}>
                    <View
                      collapsable={false}
                      style={[styles.locationChevron, {borderColor: theme.muted}]}
                    />
                  </View>
                </View>
                <Text
                  ellipsizeMode="middle"
                  numberOfLines={1}
                  style={[styles.locationPath, {color: theme.subdued}]}
                  testID="file-current-path">
                  {pathLabel(root, path)}
                </Text>
              </InteractivePressable>
            </View>

            {/* Folder contents: explicit loading / error / empty states work in every subfolder */}
            <View collapsable={false} style={styles.listContainer}>
              {loading && entries.length === 0 ? (
                <View style={styles.centerState} testID="file-explorer-loading">
                  <ActivityIndicator color={theme.accent} size="small" />
                  <Text style={[styles.centerMuted, {color: theme.muted}]}>Loading folder…</Text>
                </View>
              ) : error !== undefined ? (
                <View style={styles.errorState}>
                  <Notice
                    actions={(
                      <HorusButton
                        compact
                        label="Try again"
                        onPress={() => { void refresh(root, path, {bypassCache: true}); }}
                        testID="file-refresh"
                        variant="secondary"
                      />
                    )}
                    body={error}
                    bodyTestID="file-explorer-error"
                    title="Couldn't load folder"
                    tone="danger"
                  />
                </View>
              ) : entries.length === 0 ? (
                <View style={styles.centerState} testID="file-explorer-empty">
                  <View
                    style={[
                      styles.emptyCard,
                      {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
                    ]}>
                    <View
                      style={[
                        styles.emptyIconWell,
                        {backgroundColor: theme.accentDim},
                      ]}>
                      <EntryIcon
                        kind="folder"
                        size={18}
                        style={styles.iconWellGlyph}
                        tint={theme.accent}
                      />
                    </View>
                    <Text style={[styles.emptyTitle, {color: theme.ink}]}>This folder is empty.</Text>
                    <Text style={[styles.centerMuted, {color: theme.muted}]}>
                      Add files from your phone, or ask an agent to make some.
                    </Text>
                  </View>
                </View>
              ) : (
                <FlatList
                  contentContainerStyle={styles.listContent}
                  data={listRows}
                  initialNumToRender={20}
                  keyboardShouldPersistTaps="handled"
                  keyExtractor={keyExtractor}
                  ListFooterComponent={
                    truncated || hiddenInvalidNameCount > 0 ? (
                      <View style={styles.footer}>
                        {truncated ? (
                          <Text style={[styles.footerNote, {color: theme.subdued}]}>
                            {totalCount !== undefined && totalCount > entries.length
                              ? `Showing ${GUEST_FILE_LIST_LIMIT.toLocaleString('en-US')} of ${totalCount.toLocaleString('en-US')}+ items.`
                              : `Showing the first ${GUEST_FILE_LIST_LIMIT.toLocaleString('en-US')} items.`}
                          </Text>
                        ) : null}
                        {hiddenInvalidNameCount > 0 ? (
                          <Text
                            style={[styles.footerNote, {color: theme.subdued}]}
                            testID="file-hidden-invalid-names">
                            {hiddenInvalidNameCount === 1
                              ? '1 entry with a non-UTF-8 name is hidden.'
                              : `${hiddenInvalidNameCount} entries with non-UTF-8 names are hidden.`}
                          </Text>
                        ) : null}
                      </View>
                    ) : undefined
                  }
                  maxToRenderPerBatch={20}
                  refreshControl={
                    <RefreshControl
                      colors={[theme.accent]}
                      onRefresh={() => { void refresh(root, path, {bypassCache: true, pullRefresh: true}); }}
                      progressBackgroundColor={theme.panelRaised}
                      refreshing={refreshing}
                      tintColor={theme.accent}
                    />
                  }
                  removeClippedSubviews={false}
                  renderItem={renderListRow}
                  testID="file-entries-list"
                  windowSize={5}
                />
              )}
            </View>

            {/* Bottom bar: single primary action + folder ⋯ menu */}
            <View
              collapsable={false}
              style={[
                styles.bottomBar,
                {backgroundColor: theme.surfaceStrong, borderTopColor: theme.borderSoft},
              ]}>
              <View collapsable={false} style={styles.primaryButtonWrap}>
                <InteractivePressable
                  accessibilityLabel={busyMutation ? 'Adding files…' : '+ Add files here'}
                  accessibilityRole="button"
                  accessibilityState={{disabled: !canImport}}
                  collapsable={false}
                  disabled={!canImport}
                  hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                  onPress={() => { void handleImport(); }}
                  style={[
                    styles.primaryButton,
                    {backgroundColor: theme.accent, opacity: canImport ? 1 : 0.4},
                  ]}
                  testID="file-import">
                  <Text numberOfLines={1} style={[styles.primaryLabel, {color: theme.inset}]}>
                    {busyMutation ? 'Adding files…' : '+ Add files here'}
                  </Text>
                </InteractivePressable>
              </View>
              <InteractivePressable
                accessibilityLabel="Folder actions"
                accessibilityRole="button"
                collapsable={false}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={() => setActiveSheet('folder-menu')}
                style={[
                  styles.menuButton,
                  {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
                ]}
                testID="file-folder-menu">
                <View accessibilityElementsHidden importantForAccessibility="no" style={styles.dotsRow}>
                  <View style={[styles.dot, {backgroundColor: theme.ink}]} />
                  <View style={[styles.dot, {backgroundColor: theme.ink}]} />
                  <View style={[styles.dot, {backgroundColor: theme.ink}]} />
                </View>
              </InteractivePressable>
            </View>
          </View>
        )}

        {/* Export progress & auto-dismissing toasts stay visible over both listing and Quick Look */}
        {exporting ? (
          <View
            collapsable={false}
            style={[
              styles.floatingBanner,
              {backgroundColor: theme.panelRaised, borderColor: theme.border},
            ]}
            testID="file-export-progress">
            <Text numberOfLines={1} style={[styles.bannerText, {color: theme.ink}]}>
              {exportProgressText}
            </Text>
            <HorusButton
              compact
              label="Stop"
              onPress={() => { void cancelGuestExport(); }}
              testID="file-export-stop"
              variant="destructive"
            />
          </View>
        ) : exportResult !== undefined ? (
          <InteractivePressable
            accessibilityRole="button"
            onPress={() => setExportResult(undefined)}
            style={[
              styles.floatingToast,
              {
                backgroundColor: theme.panelRaised,
                borderColor: exportResult.kind === 'error' ? theme.dangerBorder : theme.border,
              },
            ]}>
            <Text
              style={[
                styles.toastText,
                {color: exportResult.kind === 'error' ? theme.danger : theme.ink},
              ]}
              testID="file-export-result">
              {exportMessage(exportResult)}
            </Text>
          </InteractivePressable>
        ) : notice !== undefined ? (
          <InteractivePressable
            accessibilityRole="button"
            onPress={() => setNotice(undefined)}
            style={[
              styles.floatingToast,
              {
                backgroundColor: theme.panelRaised,
                borderColor: notice.isError ? theme.dangerBorder : theme.borderSoft,
              },
            ]}>
            <Text
              style={[
                styles.toastText,
                {color: notice.isError ? theme.danger : theme.ink},
              ]}
              testID="file-notice">
              {notice.text}
            </Text>
          </InteractivePressable>
        ) : null}

        {/* Path popup (ancestors + Locations) */}
        {activeSheet === 'locations' ? (
          <ActionSheet
            onDismiss={() => setActiveSheet(undefined)}
            sections={locationSections}
            testID="file-location-sheet"
            visible
          />
        ) : null}

        {/* "This folder" ActionSheet */}
        {activeSheet === 'folder-menu' ? (
          <ActionSheet
            headerContent={
              onOpenInTerminal !== undefined ? (
                <View>
                  <Text style={[styles.openHereCaption, {color: theme.subdued}]}>OPEN HERE IN</Text>
                  <View style={styles.tileRow}>
                    {OPEN_HERE_TARGETS.map(({target, label}) => (
                      <InteractivePressable
                        key={target}
                        accessibilityLabel={`Open ${currentFolderName} in ${label}`}
                        accessibilityRole="button"
                        onPress={() => {
                          setActiveSheet(undefined);
                          onOpenInTerminal({root, path, target});
                        }}
                        style={[
                          styles.agentTile,
                          {backgroundColor: theme.panel, borderColor: theme.borderSoft},
                        ]}
                        testID={`file-open-terminal-${target}`}>
                        {target === 'shell' ? (
                          <Text style={[styles.shellTileGlyph, {color: theme.accent}]}>&gt;_</Text>
                        ) : (
                          <Image
                            accessibilityElementsHidden
                            importantForAccessibility="no"
                            resizeMode="contain"
                            source={HARNESS_LOGO_SOURCES[target]}
                            style={[
                              styles.agentLogo,
                              target === 'codex' ? {tintColor: theme.ink} : null,
                            ]}
                          />
                        )}
                        <Text numberOfLines={1} style={[styles.agentLabel, {color: theme.ink}]}>
                          {label}
                        </Text>
                      </InteractivePressable>
                    ))}
                  </View>
                </View>
              ) : undefined
            }
            onDismiss={() => setActiveSheet(undefined)}
            sections={folderMenuSections}
            subtitle={pathLabel(root, path)}
            testID="file-folder-menu-sheet"
            title={currentFolderName}
            visible
          />
        ) : null}

        {/* Quick Look file ActionSheet */}
        {activeSheet === 'preview-menu' ? (
          <ActionSheet
            onDismiss={() => setActiveSheet(undefined)}
            sections={previewMenuSections}
            subtitle={previewSheetSubtitle}
            testID="file-preview-menu-sheet"
            title={previewName}
            visible
          />
        ) : null}

        {/* New folder dialog */}
        {activeDialog === 'create-folder' ? (
          <NameDialog
            busy={busyMutation}
            confirmLabel="Create"
            confirmTestID="file-create-submit"
            error={dialogError}
            inputTestID="file-create-input"
            onCancel={() => {
              setActiveDialog(undefined);
              setDialogError(undefined);
            }}
            onChangeText={text => {
              setNameDraft(text);
              if (dialogError !== undefined) setDialogError(undefined);
            }}
            onSubmit={() => { void handleCreateFolder(); }}
            placeholder="Folder name"
            testID="file-create-panel"
            title="New folder"
            value={nameDraft}
            visible
          />
        ) : null}

        {/* Rename file or folder dialog */}
        {activeDialog === 'rename-file' || activeDialog === 'rename-folder' ? (
          <NameDialog
            busy={busyMutation}
            confirmLabel="Rename"
            confirmTestID="file-rename-submit"
            error={dialogError}
            initialSelectionEnd={nameSelectionEnd}
            inputTestID="file-rename-input"
            onCancel={() => {
              setActiveDialog(undefined);
              setDialogError(undefined);
            }}
            onChangeText={text => {
              setNameDraft(text);
              if (dialogError !== undefined) setDialogError(undefined);
            }}
            onSubmit={() => { void handleRenameSubmit(); }}
            placeholder="New name"
            testID="file-rename-panel"
            title="Rename"
            value={nameDraft}
            visible
          />
        ) : null}

        {/* Delete file or folder confirmation */}
        {activeDialog === 'delete-file' || activeDialog === 'delete-folder' ? (
          <ConfirmDialog
            body={deleteDialogBody}
            busy={busyMutation}
            confirmLabel="Delete"
            confirmTestID="file-delete-confirm"
            destructive
            error={dialogError}
            onCancel={() => {
              setActiveDialog(undefined);
              setDialogError(undefined);
            }}
            onConfirm={() => { void handleDeleteConfirm(); }}
            testID="file-delete-panel"
            title={deleteDialogTitle}
            visible
          />
        ) : null}

        {/* Download as .zip confirmation */}
        {activeDialog === 'export-zip' ? (
          <ConfirmDialog
            body="Saves to Download/Horus and skips .git, node_modules and build. Hidden files such as .env are included, and other apps can read them there."
            cancelTestID="file-export-cancel"
            confirmLabel="Download"
            confirmTestID="file-export-run"
            onCancel={() => setActiveDialog(undefined)}
            onConfirm={() => { void handleExportZip(); }}
            testID="file-export-confirm"
            title={`Download "${currentFolderName}" as a .zip?`}
            visible
          />
        ) : null}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  browserBody: {
    flex: 1,
  },
  locationBar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  upButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  upChevron: {
    borderBottomWidth: 1.8,
    borderLeftWidth: 1.8,
    height: 7,
    marginLeft: 2.5,
    transform: [{rotate: '45deg'}],
    width: 7,
  },
  locationButton: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  locationTitlePill: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 7,
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
  },
  locationTitle: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  locationChevronWrap: {
    alignItems: 'center',
    flexShrink: 0,
    height: 10,
    justifyContent: 'center',
    width: 10,
  },
  locationChevron: {
    borderBottomWidth: 1.6,
    borderRightWidth: 1.6,
    height: 5.5,
    marginTop: -2,
    transform: [{rotate: '45deg'}],
    width: 5.5,
  },
  locationPath: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    marginLeft: 2,
    marginTop: 3,
  },
  listContainer: {
    flex: 1,
    minHeight: 0,
  },
  listContent: {
    paddingBottom: 24,
    paddingTop: 12,
  },
  cardRowSlice: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
    overflow: 'hidden',
  },
  cardRowFirst: {
    borderTopLeftRadius: 13,
    borderTopRightRadius: 13,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardRowLast: {
    borderBottomLeftRadius: 13,
    borderBottomRightRadius: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 54,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 52,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  iconWell: {
    alignItems: 'center',
    borderRadius: 8,
    height: 30,
    justifyContent: 'center',
    marginRight: 11,
    width: 30,
  },
  iconWellGlyph: {
    marginRight: 0,
  },
  rowGlyph: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  rowName: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13.5,
    fontWeight: '500',
    letterSpacing: -0.1,
    marginRight: 10,
  },
  rowMeta: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    maxWidth: '42%',
  },
  rowChevron: {
    borderRightWidth: 1.6,
    borderTopWidth: 1.6,
    height: 6.5,
    marginRight: 2,
    transform: [{rotate: '45deg'}],
    width: 6.5,
  },
  hiddenToggle: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 14,
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  hiddenToggleSpaced: {
    marginTop: 12,
  },
  hiddenToggleExpanded: {
    marginBottom: 8,
  },
  hiddenToggleLeft: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: 9,
  },
  hiddenChevron: {
    borderBottomWidth: 1.6,
    borderRightWidth: 1.6,
    height: 5.5,
    width: 5.5,
  },
  hiddenChevronRight: {
    marginLeft: 1,
    transform: [{rotate: '-45deg'}],
  },
  hiddenChevronDown: {
    marginTop: -2,
    transform: [{rotate: '45deg'}],
  },
  hiddenLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  hiddenHint: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontWeight: '500',
    marginLeft: 8,
  },
  centerState: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  errorState: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  emptyCard: {
    alignItems: 'center',
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 320,
    paddingHorizontal: 20,
    paddingVertical: 22,
    width: '100%',
  },
  emptyIconWell: {
    alignItems: 'center',
    borderRadius: 10,
    height: 40,
    justifyContent: 'center',
    marginBottom: 12,
    width: 40,
  },
  emptyTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  centerMuted: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 6,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  footerNote: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 4,
  },
  bottomBar: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 11,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  primaryButtonWrap: {
    flex: 1,
    minWidth: 0,
  },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 15,
    width: '100%',
  },
  primaryLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  menuButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    height: 40,
    justifyContent: 'center',
    width: 44,
  },
  dotsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 3.5,
  },
  dot: {
    borderRadius: 2,
    height: 3.5,
    width: 3.5,
  },
  floatingBanner: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    bottom: 66,
    flexDirection: 'row',
    justifyContent: 'space-between',
    left: 14,
    minHeight: 44,
    paddingLeft: 13,
    paddingRight: 8,
    paddingVertical: 6,
    position: 'absolute',
    right: 14,
    zIndex: 20,
  },
  bannerText: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    marginRight: 10,
  },
  floatingToast: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    bottom: 66,
    left: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    position: 'absolute',
    right: 14,
    zIndex: 20,
  },
  toastText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
  },
  sheetIconWell: {
    alignItems: 'center',
    borderRadius: 7.5,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  openHereCaption: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.75,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  tileRow: {
    flexDirection: 'row',
    gap: 8,
  },
  agentTile: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    justifyContent: 'center',
    minHeight: 58,
    paddingHorizontal: 4,
    paddingVertical: 7,
  },
  shellTileGlyph: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 16,
    fontWeight: '700',
    height: 20,
    lineHeight: 20,
  },
  agentLogo: {
    height: 20,
    width: 20,
  },
  agentLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 5,
  },
  disabled: {
    opacity: 0.4,
  },
});
