import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {GUEST_FILE_PREVIEW_MAX_BYTES} from '../files/fileExplorer';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {EntryIcon} from './EntryIcon';
import {InteractivePressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

export type QuickLookUnsupportedReason = 'binary' | 'too_large';

export type FilePreviewPaneProps = Readonly<{
  fileName: string;
  folderName: string;
  sizeBytes?: number;
  loading: boolean;
  error?: string;
  unsupportedReason?: QuickLookUnsupportedReason;
  /** Validated file:// URI when viewing an image. */
  imageUri?: string;
  content?: string;
  hasMore: boolean;
  loadingMore: boolean;
  capped: boolean;
  busy?: boolean;
  onClose: () => void;
  onRetry: () => void;
  onLoadMore: () => void;
  onShare: () => void;
  onSaveToDownloads: () => void;
  onOpenMenu: () => void;
}>;

type TextBlock = Readonly<{
  id: string;
  startLine: number;
  lines: readonly string[];
  text: string;
}>;

const LINES_PER_BLOCK = 40;
const VIRTUALIZE_LINE_THRESHOLD = 120;

const CODE_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs',
  'py', 'rs', 'go', 'kt', 'kts', 'java',
  'c', 'h', 'cc', 'cpp', 'hpp', 'cs',
  'rb', 'php', 'swift', 'dart', 'lua', 'zig',
  'sh', 'bash', 'zsh', 'fish',
  'json', 'yaml', 'yml', 'toml', 'xml', 'html', 'htm', 'css', 'scss',
  'sql', 'gradle', 'mk', 'cmake', 'nix', 'ini', 'conf', 'cfg', 'env',
]);

const CODE_FILENAMES = new Set([
  'makefile', 'dockerfile', 'jenkinsfile', 'procfile', 'gemfile', 'rakefile', 'justfile',
  '.bashrc', '.zshrc', '.profile', '.gitignore', '.gitattributes', '.env',
]);

const TYPE_LABELS: Readonly<Record<string, string>> = {
  md: 'Markdown',
  markdown: 'Markdown',
  txt: 'Text',
  log: 'Log',
  ts: 'TypeScript',
  tsx: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  json: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  html: 'HTML',
  htm: 'HTML',
  css: 'CSS',
  py: 'Python',
  rs: 'Rust',
  go: 'Go',
  kt: 'Kotlin',
  kts: 'Kotlin',
  java: 'Java',
  c: 'C',
  h: 'C Header',
  cpp: 'C++',
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  sql: 'SQL',
  png: 'PNG',
  jpg: 'JPEG',
  jpeg: 'JPEG',
  webp: 'WebP',
  gif: 'GIF',
  bmp: 'BMP',
  svg: 'SVG',
  pdf: 'PDF',
  zip: 'ZIP',
  gz: 'GZIP',
  tar: 'TAR',
  apk: 'APK',
};

export function isCodeFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (CODE_FILENAMES.has(lower)) return true;
  const dot = lower.lastIndexOf('.');
  if (dot <= 0 || dot === lower.length - 1) return false;
  return CODE_EXTENSIONS.has(lower.slice(dot + 1));
}

export function fileTypeLabelForName(fileName: string): string {
  const lower = fileName.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot <= 0 || dot === lower.length - 1) return 'File';
  const ext = lower.slice(dot + 1);
  return TYPE_LABELS[ext] ?? ext.toUpperCase();
}

function badgeLabelForName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return 'FILE';
  return fileName.slice(dot + 1, dot + 6).toUpperCase();
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.ceil(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function buildTextBlocks(content: string): readonly TextBlock[] {
  const lines = content.split('\n');
  const blocks: TextBlock[] = [];
  for (let start = 0; start < lines.length; start += LINES_PER_BLOCK) {
    const slice = lines.slice(start, start + LINES_PER_BLOCK);
    blocks.push({
      id: `b-${start}`,
      startLine: start + 1,
      lines: slice,
      text: slice.join('\n'),
    });
  }
  return blocks;
}

const CodeLineRow = React.memo(({
  lineNumber,
  line,
  gutterMinWidth,
  borderColor,
  gutterColor,
  inkColor,
}: Readonly<{
  lineNumber: number;
  line: string;
  gutterMinWidth: number;
  borderColor: string;
  gutterColor: string;
  inkColor: string;
}>): React.JSX.Element => (
  <View style={styles.codeLineRow}>
    <Text
      selectable={false}
      style={[
        styles.lineNumber,
        {borderRightColor: borderColor, color: gutterColor, minWidth: gutterMinWidth},
      ]}>
      {String(lineNumber)}
    </Text>
    <Text selectable style={[styles.codeLineText, {color: inkColor}]}>
      {line.length === 0 ? ' ' : line}
    </Text>
  </View>
));

const TextBlockRow = React.memo(({
  block,
  showLineNumbers,
  gutterMinWidth,
  borderColor,
  gutterColor,
  inkColor,
}: Readonly<{
  block: TextBlock;
  showLineNumbers: boolean;
  gutterMinWidth: number;
  borderColor: string;
  gutterColor: string;
  inkColor: string;
}>): React.JSX.Element => {
  if (!showLineNumbers) {
    return (
      <Text selectable style={[styles.previewText, {color: inkColor}]}>
        {block.text}
      </Text>
    );
  }
  return (
    <View>
      {block.lines.map((line, offset) => (
        <CodeLineRow
          key={block.startLine + offset}
          borderColor={borderColor}
          gutterColor={gutterColor}
          gutterMinWidth={gutterMinWidth}
          inkColor={inkColor}
          line={line}
          lineNumber={block.startLine + offset}
        />
      ))}
    </View>
  );
});

/**
 * Quick Look file preview for Direction B: clean header, wrapped selectable
 * text (with automatic line numbers for code files and scroll pagination),
 * fitted images, a helpful file card for binary/unsupported files, and one
 * bottom action bar (Share / Save to Downloads / ⋯).
 */
export function FilePreviewPane({
  fileName,
  folderName,
  sizeBytes,
  loading,
  error,
  unsupportedReason,
  imageUri,
  content,
  hasMore,
  loadingMore,
  capped,
  busy = false,
  onClose,
  onRetry,
  onLoadMore,
  onShare,
  onSaveToDownloads,
  onOpenMenu,
}: FilePreviewPaneProps): React.JSX.Element {
  const theme = useTheme();
  const showLineNumbers = React.useMemo(() => isCodeFileName(fileName), [fileName]);
  const typeLabel = React.useMemo(() => fileTypeLabelForName(fileName), [fileName]);
  const lines = React.useMemo(() => (content !== undefined ? content.split('\n') : []), [content]);
  const lineCount = lines.length;
  const useBlockList = content !== undefined && (lineCount > VIRTUALIZE_LINE_THRESHOLD || hasMore || capped);
  const blocks = React.useMemo(
    () => (useBlockList && content !== undefined ? buildTextBlocks(content) : []),
    [content, useBlockList],
  );
  const gutterWidth = Math.max(2, String(lineCount).length);
  const gutterMinWidth = Math.max(28, gutterWidth * 8 + 12);

  const formattedInlineText = React.useMemo(() => {
    if (content === undefined) return '';
    if (content.length === 0) return '(Empty file)';
    if (!showLineNumbers) return content;
    return lines
      .map((line, index) => `${String(index + 1).padStart(gutterWidth, ' ')} │ ${line}`)
      .join('\n');
  }, [content, gutterWidth, lines, showLineNumbers]);

  const isTextView =
    !loading &&
    error === undefined &&
    unsupportedReason === undefined &&
    imageUri === undefined &&
    content !== undefined;

  const actionsEnabled = !loading && error === undefined;

  const metaParts: string[] = [folderName, typeLabel];
  if (sizeBytes !== undefined) metaParts.push(formatSize(sizeBytes));
  if (isTextView && !hasMore && !capped) {
    metaParts.push(`${lineCount} ${lineCount === 1 ? 'line' : 'lines'}`);
  }

  return (
    <View style={styles.container} testID="file-preview-pane">
      {/* Top location bar */}
      <View
        style={[
          styles.headerBar,
          {backgroundColor: theme.surfaceStrong, borderBottomColor: theme.borderSoft},
        ]}>
        <InteractivePressable
          accessibilityLabel="Back to folder"
          accessibilityRole="button"
          hitSlop={{top: 8, bottom: 8, left: 8, right: 10}}
          onPress={onClose}
          style={[
            styles.backButton,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
          ]}
          testID="file-preview-back">
          <View style={[styles.backChevron, {borderColor: theme.ink}]} />
        </InteractivePressable>
        <View style={styles.headerCopy}>
          <Text numberOfLines={1} style={[styles.fileName, {color: theme.ink}]}>
            {fileName}
          </Text>
          <Text numberOfLines={1} style={[styles.fileMeta, {color: theme.muted}]}>
            {metaParts.join(' · ')}
          </Text>
        </View>
      </View>

      {/* Main preview surface */}
      <View style={styles.body}>
        {loading ? (
          <View style={styles.centerState} testID="file-preview-loading">
            <ActivityIndicator color={theme.accent} size="small" />
            <Text style={[styles.centerMuted, {color: theme.muted}]}>Loading preview…</Text>
          </View>
        ) : unsupportedReason !== undefined ? (
          <View style={styles.centerState} testID="file-preview-unsupported">
            <View
              style={[
                styles.stateCard,
                {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
              ]}>
              <View
                style={[
                  styles.stateIconWell,
                  {backgroundColor: theme.inset, borderColor: theme.borderSoft},
                ]}>
                <EntryIcon kind="file" size={20} style={styles.iconReset} tint={theme.accent} />
              </View>
              <View
                style={[
                  styles.fileTypePill,
                  {backgroundColor: theme.accentDim, borderColor: theme.border},
                ]}>
                <Text style={[styles.fileTypePillText, {color: theme.accent}]}>
                  {badgeLabelForName(fileName)}
                </Text>
              </View>
              <Text style={[styles.centerTitle, {color: theme.ink}]}>
                {unsupportedReason === 'too_large'
                  ? 'This file is too big to show here.'
                  : "Horus can't show this file."}
              </Text>
              <Text style={[styles.centerMuted, {color: theme.muted}]}>
                Share it to open it in another app, or save it to Downloads.
              </Text>
            </View>
          </View>
        ) : error !== undefined ? (
          <View style={styles.errorState}>
            <Notice
              actions={(
                <HorusButton
                  compact
                  label="Try again"
                  onPress={onRetry}
                  testID="file-preview-retry"
                  variant="secondary"
                />
              )}
              body={error}
              bodyTestID="file-preview-error"
              title="Couldn't open file"
              tone="danger"
            />
          </View>
        ) : imageUri !== undefined ? (
          <View
            style={[
              styles.imageCard,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}
            testID="file-preview-image-container">
            <View style={[styles.imageWell, {backgroundColor: theme.inset}]}>
              <Image
                accessibilityLabel={`Preview of ${fileName}`}
                resizeMode="contain"
                source={{uri: imageUri}}
                style={styles.image}
                testID="file-preview-image"
              />
            </View>
          </View>
        ) : isTextView ? (
          <View
            style={[
              styles.codeCard,
              {backgroundColor: theme.terminalBg, borderColor: theme.borderSoft},
            ]}>
            {useBlockList ? (
              <FlatList
                contentContainerStyle={styles.textContent}
                data={blocks}
                initialNumToRender={10}
                keyExtractor={item => item.id}
                ListFooterComponent={
                  loadingMore ? (
                    <Text style={[styles.footerNote, {color: theme.muted}]} testID="file-preview-loading-more">
                      Loading more…
                    </Text>
                  ) : capped ? (
                    <Text style={[styles.footerNote, {color: theme.subdued}]} testID="file-preview-truncated">
                      {`Showing the first ${formatSize(GUEST_FILE_PREVIEW_MAX_BYTES)}${sizeBytes !== undefined ? ` of ${formatSize(sizeBytes)}` : ''}. Share or save the file to view all of it.`}
                    </Text>
                  ) : undefined
                }
                maxToRenderPerBatch={10}
                onEndReached={hasMore && !loadingMore && !capped ? onLoadMore : undefined}
                onEndReachedThreshold={0.4}
                removeClippedSubviews={false}
                renderItem={({item}) => (
                  <TextBlockRow
                    block={item}
                    borderColor={theme.borderSoft}
                    gutterColor={theme.subdued}
                    gutterMinWidth={gutterMinWidth}
                    inkColor={theme.ink}
                    showLineNumbers={showLineNumbers}
                  />
                )}
                style={styles.codeScroll}
                testID="file-preview-content"
                windowSize={5}
              />
            ) : (
              <ScrollView
                contentContainerStyle={styles.textContent}
                style={styles.codeScroll}>
                {content.length > 0 && showLineNumbers && lines.length > 1 ? (
                  <View testID="file-preview-content">
                    {lines.map((line, index) => (
                      <CodeLineRow
                        key={index}
                        borderColor={theme.borderSoft}
                        gutterColor={theme.subdued}
                        gutterMinWidth={gutterMinWidth}
                        inkColor={theme.ink}
                        line={line}
                        lineNumber={index + 1}
                      />
                    ))}
                  </View>
                ) : (
                  <Text
                    selectable
                    style={[
                      styles.previewText,
                      {color: content.length === 0 ? theme.muted : theme.ink},
                    ]}
                    testID="file-preview-content">
                    {formattedInlineText}
                  </Text>
                )}
              </ScrollView>
            )}
          </View>
        ) : null}
      </View>

      {/* Single bottom action bar */}
      <View
        style={[
          styles.bottomBar,
          {backgroundColor: theme.surfaceStrong, borderTopColor: theme.borderSoft},
        ]}>
        <InteractivePressable
          accessibilityLabel="Share"
          accessibilityRole="button"
          accessibilityState={{disabled: !actionsEnabled}}
          disabled={!actionsEnabled}
          hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
          onPress={onShare}
          style={[
            styles.primaryButton,
            {backgroundColor: theme.accent},
            !actionsEnabled && styles.disabled,
          ]}
          testID="file-preview-share">
          <Text numberOfLines={1} style={[styles.primaryLabel, {color: theme.inset}]}>
            Share
          </Text>
        </InteractivePressable>
        <InteractivePressable
          accessibilityLabel="Save to Downloads"
          accessibilityRole="button"
          accessibilityState={{disabled: !actionsEnabled || busy}}
          disabled={!actionsEnabled || busy}
          hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
          onPress={onSaveToDownloads}
          style={[
            styles.secondaryButton,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            (!actionsEnabled || busy) && styles.disabled,
          ]}
          testID="file-preview-download">
          <Text numberOfLines={1} style={[styles.secondaryLabel, {color: theme.ink}]}>
            Save to Downloads
          </Text>
        </InteractivePressable>
        <InteractivePressable
          accessibilityLabel="File actions"
          accessibilityRole="button"
          accessibilityState={{disabled: !actionsEnabled}}
          disabled={!actionsEnabled}
          hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
          onPress={onOpenMenu}
          style={[
            styles.menuButton,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            !actionsEnabled && styles.disabled,
          ]}
          testID="file-preview-menu">
          <View accessibilityElementsHidden importantForAccessibility="no" style={styles.dotsRow}>
            <View style={[styles.dot, {backgroundColor: theme.ink}]} />
            <View style={[styles.dot, {backgroundColor: theme.ink}]} />
            <View style={[styles.dot, {backgroundColor: theme.ink}]} />
          </View>
        </InteractivePressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  backButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    height: 30,
    justifyContent: 'center',
    width: 30,
  },
  backChevron: {
    borderBottomWidth: 1.8,
    borderLeftWidth: 1.8,
    height: 7,
    marginLeft: 2.5,
    transform: [{rotate: '45deg'}],
    width: 7,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  fileName: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  fileMeta: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    marginTop: 1.5,
  },
  body: {
    flex: 1,
    minHeight: 0,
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
  stateCard: {
    alignItems: 'center',
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: 320,
    paddingHorizontal: 20,
    paddingVertical: 22,
    width: '100%',
  },
  stateIconWell: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: 'center',
    marginBottom: 12,
    width: 44,
  },
  iconReset: {
    marginRight: 0,
  },
  fileTypePill: {
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  fileTypePillText: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  centerTitle: {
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
  imageCard: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    margin: 12,
    overflow: 'hidden',
    padding: 8,
  },
  imageWell: {
    alignItems: 'center',
    borderRadius: 8,
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
    padding: 8,
  },
  image: {
    height: '100%',
    minHeight: 220,
    width: '100%',
  },
  codeCard: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    margin: 12,
    overflow: 'hidden',
  },
  codeScroll: {
    flex: 1,
  },
  textContent: {
    paddingBottom: 24,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  codeLineRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
  lineNumber: {
    borderRightWidth: StyleSheet.hairlineWidth,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    lineHeight: 18,
    marginRight: 10,
    paddingRight: 8,
    textAlign: 'right',
  },
  codeLineText: {
    flex: 1,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 18,
  },
  previewText: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 18,
  },
  footerNote: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 17,
    marginTop: 12,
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
  primaryButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 15,
  },
  primaryLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  secondaryButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1.4,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 15,
  },
  secondaryLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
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
  disabled: {
    opacity: 0.45,
  },
});
