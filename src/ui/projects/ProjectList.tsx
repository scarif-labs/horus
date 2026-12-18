import React from 'react';
import {
  FlatList,
  PixelRatio,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type ListRenderItemInfo,
} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {WORKSPACE_PROJECTS_DIRECTORY} from '../../projects/projectCommands';
import type {ProjectSummary} from '../../projects/projectTypes';
import {EntryIcon} from '../EntryIcon';
import {InteractivePressable as Pressable} from '../InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../typography';

const FILTER_THRESHOLD = 8;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const CARD_RADIUS = 13;
const PANE_PADDING_TOP = 4;
const ROW_PADDING_VERTICAL = 9;
const NAME_LINE_HEIGHT = 18;
const DETAIL_GAP = 1.5;
const DETAIL_LINE_HEIGHT = 16;
// About two screens of rows; the rest mount as the list scrolls.
const INITIAL_ROWS = 16;

/** Stable selection key that distinguishes local folders from GitHub repos (and same-name repos under different owners). */
export function projectSelectionKey(project: ProjectSummary): string {
  return project.remote !== undefined ? `github:${project.path}` : `local:${project.name}`;
}

export function projectTargetPath(project: ProjectSummary): string {
  return project.remote !== undefined ? `${WORKSPACE_PROJECTS_DIRECTORY}/${project.name}` : project.path;
}

export function formatProjectTimestamp(ms: number | undefined, nowMs: number): string | undefined {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return undefined;
  const diffMs = Math.max(0, nowMs - ms);
  if (diffMs < 60_000) return 'just now';
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}m ago`;
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)}h ago`;
  const date = new Date(ms);
  if (diffMs < 7 * 86_400_000) return WEEKDAYS[date.getDay()];
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

/**
 * Every row has one fixed height, grown with the system font size, so the
 * list can place rows it has not measured (getItemLayout).
 */
export function projectRowHeight(fontScale: number): number {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  return Math.max(52, Math.ceil(2 * ROW_PADDING_VERTICAL + DETAIL_GAP + (NAME_LINE_HEIGHT + DETAIL_LINE_HEIGHT) * scale));
}

/**
 * The projects whose name or path contains the lower-cased query.
 * `searchKeys[i]` is project i's lower-cased "name\npath".
 */
export function filterProjects(
  projects: readonly ProjectSummary[],
  searchKeys: readonly string[],
  normalizedQuery: string,
): readonly ProjectSummary[] {
  if (normalizedQuery.length === 0) return projects;
  return projects.filter((_, index) => searchKeys[index].includes(normalizedQuery));
}

/** The picker's scroller for states without a list (loading, empty, sign-in). */
export function ProjectPaneScroll({children}: Readonly<{children: React.ReactNode}>): React.JSX.Element {
  return (
    <ScrollView
      contentContainerStyle={styles.paneContent}
      keyboardShouldPersistTaps="handled"
      style={styles.paneScroll}>
      {children}
    </ScrollView>
  );
}

export type ProjectListProps = Readonly<{
  kind: 'local' | 'github';
  toolName: string;
  projects: readonly ProjectSummary[];
  selectedKey?: string;
  localProjectNames?: ReadonlySet<string>;
  runningSessionsByPath?: ReadonlyMap<string, string>;
  lastOpenedAtByName?: Readonly<Record<string, number>>;
  onSelect: (key: string) => void;
  onActivateSelected: () => void;
  /**
   * Content above the filter. The list is the picker's scroller (a list inside
   * a ScrollView cannot virtualize), so the screen's header scrolls with it.
   */
  header?: React.ReactNode;
}>;

export function ProjectList({
  kind,
  toolName,
  projects,
  selectedKey,
  localProjectNames,
  runningSessionsByPath,
  lastOpenedAtByName,
  onSelect,
  onActivateSelected,
  header,
}: ProjectListProps): React.JSX.Element {
  const theme = useTheme();
  const [filterQuery, setFilterQuery] = React.useState('');
  const [filterFocused, setFilterFocused] = React.useState(false);
  const [headerHeight, setHeaderHeight] = React.useState(0);
  const rowHeight = projectRowHeight(PixelRatio.getFontScale());

  const showFilter = projects.length > FILTER_THRESHOLD;
  const normalizedQuery = showFilter ? filterQuery.trim().toLowerCase() : '';
  // Lower-cased once per list, not once per row per keystroke.
  const searchKeys = React.useMemo(
    () => projects.map(project => `${project.name}\n${project.path}`.toLowerCase()),
    [projects],
  );
  const visibleProjects = React.useMemo(
    () => filterProjects(projects, searchKeys, normalizedQuery),
    [normalizedQuery, projects, searchKeys],
  );
  const lastIndex = visibleProjects.length - 1;
  const nowMs = Date.now();

  // Rows keep one press handler for their lifetime; it reads the latest callbacks.
  const callbacksRef = React.useRef({onSelect, onActivateSelected});
  callbacksRef.current = {onSelect, onActivateSelected};
  const handleRowPress = React.useCallback((key: string, selected: boolean) => {
    if (selected) {
      callbacksRef.current.onActivateSelected();
    } else {
      callbacksRef.current.onSelect(key);
    }
  }, []);

  const renderItem = React.useCallback(
    ({item: project, index}: ListRenderItemInfo<ProjectSummary>) => {
      const key = projectSelectionKey(project);
      const selected = key === selectedKey;
      const targetPath = projectTargetPath(project);
      const alreadyLocal = kind === 'github' && (localProjectNames?.has(project.name) ?? false);
      const isLocalVisual = kind === 'local' || alreadyLocal;
      const isRunning = isLocalVisual && runningSessionsByPath?.has(targetPath) === true;

      let detail: string;
      if (kind === 'github') {
        detail = project.path;
      } else {
        const openedText = formatProjectTimestamp(lastOpenedAtByName?.[project.name], nowMs);
        const modifiedText = formatProjectTimestamp(project.modifiedMs, nowMs);
        detail =
          openedText !== undefined
            ? `opened ${openedText}`
            : modifiedText !== undefined
              ? `changed ${modifiedText}`
              : project.path;
      }

      const accessibilityLabel =
        kind === 'local'
          ? `${project.name}${isRunning ? ', already running' : ''}. ${selected ? `Selected. Tap again to ${isRunning ? 'switch to it' : `open in ${toolName}`}` : `Select to open in ${toolName}`}`
          : `${project.name}, ${project.path}${alreadyLocal ? ', also on phone' : ''}${isRunning ? ', already running' : ''}. ${selected ? `Selected. Tap again to ${isRunning ? 'switch to it' : alreadyLocal ? `open in ${toolName}` : `clone and open in ${toolName}`}` : `Select to ${alreadyLocal ? 'open' : 'clone and open'} in ${toolName}`}`;

      return (
        <ProjectRow
          accessibilityLabel={accessibilityLabel}
          alreadyLocal={alreadyLocal}
          detail={detail}
          first={index === 0}
          height={rowHeight}
          isLocalVisual={isLocalVisual}
          isRunning={isRunning}
          kind={kind}
          last={index === lastIndex}
          name={project.name}
          onPressRow={handleRowPress}
          rowKey={key}
          selected={selected}
        />
      );
    },
    [handleRowPress, kind, lastIndex, lastOpenedAtByName, localProjectNames, nowMs, rowHeight, runningSessionsByPath, selectedKey, toolName],
  );

  const getItemLayout = React.useCallback(
    (_data: ArrayLike<ProjectSummary> | null | undefined, index: number) => ({
      length: rowHeight,
      offset: PANE_PADDING_TOP + headerHeight + rowHeight * index,
      index,
    }),
    [headerHeight, rowHeight],
  );

  const handleHeaderLayout = React.useCallback((event: LayoutChangeEvent) => {
    setHeaderHeight(event.nativeEvent.layout.height);
  }, []);

  const listHeader = (
    <View onLayout={handleHeaderLayout}>
      {header}
      {showFilter ? (
        <View
          style={[
            styles.filterBar,
            {
              backgroundColor: theme.inset,
              borderColor: filterFocused ? theme.accent : theme.borderSoft,
              borderWidth: filterFocused ? 1.5 : StyleSheet.hairlineWidth,
            },
          ]}>
          <EntryIcon
            kind="search"
            size={14}
            style={styles.searchIcon}
            tint={filterFocused ? theme.accent : theme.subdued}
          />
          <TextInput
            accessibilityLabel={kind === 'local' ? 'Filter folders on this phone' : 'Filter GitHub repositories'}
            autoCapitalize="none"
            autoCorrect={false}
            onBlur={() => setFilterFocused(false)}
            onChangeText={setFilterQuery}
            onFocus={() => setFilterFocused(true)}
            placeholder={kind === 'local' ? 'Filter folders…' : 'Filter repositories…'}
            placeholderTextColor={theme.subdued}
            returnKeyType="search"
            style={[styles.filterInput, {color: theme.ink}]}
            testID="project-filter-input"
            value={filterQuery}
          />
          {filterQuery.length > 0 ? (
            <Pressable
              accessibilityLabel="Clear filter"
              accessibilityRole="button"
              hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
              onPress={() => setFilterQuery('')}
              style={[styles.clearFilter, {backgroundColor: theme.panelRaised}]}
              testID="project-filter-clear">
              <Text style={[styles.clearFilterText, {color: theme.muted}]}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <FlatList
      ListEmptyComponent={(
        <View
          style={[
            styles.noMatch,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
          ]}
          testID="project-filter-empty">
          <Text style={[styles.noMatchText, {color: theme.muted}]}>
            {`No matches for “${filterQuery.trim()}”.`}
          </Text>
        </View>
      )}
      ListHeaderComponent={listHeader}
      contentContainerStyle={styles.paneContent}
      data={visibleProjects}
      getItemLayout={getItemLayout}
      initialNumToRender={INITIAL_ROWS}
      keyExtractor={projectSelectionKey}
      keyboardShouldPersistTaps="handled"
      maxToRenderPerBatch={INITIAL_ROWS}
      renderItem={renderItem}
      style={styles.paneScroll}
      testID={kind === 'local' ? 'project-local-list' : 'project-github-list'}
    />
  );
}

type ProjectRowProps = Readonly<{
  rowKey: string;
  name: string;
  detail: string;
  accessibilityLabel: string;
  kind: 'local' | 'github';
  selected: boolean;
  alreadyLocal: boolean;
  isLocalVisual: boolean;
  isRunning: boolean;
  first: boolean;
  last: boolean;
  height: number;
  onPressRow: (key: string, selected: boolean) => void;
}>;

/**
 * One row of the grouped card. The card's rounded border is split across the
 * rows (first and last carry its top and bottom) so each row stays a
 * separate, recyclable list cell. Memoised: a selection change re-renders
 * only the two rows whose `selected` flips.
 */
function ProjectRowView({
  rowKey,
  name,
  detail,
  accessibilityLabel,
  kind,
  selected,
  alreadyLocal,
  isLocalVisual,
  isRunning,
  first,
  last,
  height,
  onPressRow,
}: ProjectRowProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.rowShell,
        {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft, height},
        first && styles.rowShellFirst,
        last && styles.rowShellLast,
      ]}>
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        accessibilityState={{selected}}
        onPress={() => onPressRow(rowKey, selected)}
        style={[
          styles.row,
          selected && {backgroundColor: theme.accentSurface},
        ]}
        testID={`project-${name}`}>
        <View
          style={[
            styles.iconWell,
            {
              backgroundColor: isLocalVisual ? theme.accentDim : theme.inset,
            },
          ]}>
          <EntryIcon
            kind={isLocalVisual ? 'folder' : 'folder-outline'}
            size={15}
            style={styles.iconWellGlyph}
            tint={isLocalVisual || selected ? theme.accent : theme.muted}
          />
        </View>
        <View style={styles.copy}>
          <Text
            numberOfLines={1}
            style={[
              styles.name,
              selected && styles.nameSelected,
              {color: theme.ink},
            ]}>
            {name}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.detail,
              kind === 'github' && styles.monoDetail,
              {color: theme.muted},
            ]}>
            {detail}
          </Text>
        </View>
        <View style={styles.trailing}>
          {isRunning ? (
            <View
              style={[
                styles.runningPill,
                {backgroundColor: theme.accentDim, borderColor: theme.border},
              ]}
              testID={`project-${name}-running`}>
              <View style={[styles.runningDot, {backgroundColor: theme.accent}]} />
              <Text numberOfLines={1} style={[styles.runningBadge, {color: theme.accent}]}>
                running
              </Text>
            </View>
          ) : alreadyLocal ? (
            <View
              style={[
                styles.localPill,
                {backgroundColor: theme.inset, borderColor: theme.borderSoft},
              ]}
              testID={`project-${name}-local-badge`}>
              <Text numberOfLines={1} style={[styles.localBadge, {color: theme.muted}]}>
                on phone
              </Text>
            </View>
          ) : null}
          {selected ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[styles.checkBadge, {backgroundColor: theme.accent}]}
              testID={`project-${name}-selected`}>
              <EntryIcon
                kind="check"
                size={10}
                style={styles.iconWellGlyph}
                tint={theme.inset}
              />
            </View>
          ) : null}
        </View>
      </Pressable>
      {first ? null : (
        <View style={[styles.insetDivider, {backgroundColor: theme.borderSoft}]} />
      )}
    </View>
  );
}

const ProjectRow = React.memo(ProjectRowView);

const styles = StyleSheet.create({
  paneScroll: {
    flex: 1,
  },
  paneContent: {
    paddingBottom: 20,
    paddingHorizontal: 14,
    paddingTop: PANE_PADDING_TOP,
  },
  filterBar: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
    minHeight: 38,
    paddingHorizontal: 11,
  },
  searchIcon: {
    marginRight: 0,
  },
  filterInput: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    paddingVertical: 7,
  },
  clearFilter: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  clearFilterText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '600',
  },
  rowShell: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  rowShellFirst: {
    borderTopLeftRadius: CARD_RADIUS,
    borderTopRightRadius: CARD_RADIUS,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowShellLast: {
    borderBottomLeftRadius: CARD_RADIUS,
    borderBottomRightRadius: CARD_RADIUS,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
    left: 54,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  row: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: 13,
    paddingVertical: ROW_PADDING_VERTICAL,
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
  copy: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13.5,
    fontWeight: '500',
    letterSpacing: -0.1,
    lineHeight: NAME_LINE_HEIGHT,
  },
  nameSelected: {
    fontWeight: '600',
  },
  detail: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: DETAIL_LINE_HEIGHT,
    marginTop: DETAIL_GAP,
  },
  monoDetail: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
  },
  trailing: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    marginLeft: 10,
  },
  runningPill: {
    alignItems: 'center',
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  runningDot: {
    borderRadius: 3,
    height: 5.5,
    width: 5.5,
  },
  runningBadge: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '600',
  },
  localPill: {
    borderRadius: 99,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  localBadge: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '500',
  },
  checkBadge: {
    alignItems: 'center',
    borderRadius: 10,
    height: 19,
    justifyContent: 'center',
    width: 19,
  },
  noMatch: {
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 16,
  },
  noMatchText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
});
