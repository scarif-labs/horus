import React from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {WORKSPACE_PROJECTS_DIRECTORY} from '../projects/projectCommands';
import {
  INITIAL_PROJECT_PICKER_STATE,
  type ProjectCloneError,
  type ProjectGithubError,
  type ProjectNewMode,
  type ProjectPickerSource,
  type ProjectPickerState,
  type ProjectSummary,
} from '../projects/projectTypes';
import {ScreenShell} from '../screen/ScreenShell';
import {ActionBar} from './controls/ActionBar';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {QuestionHeader} from './controls/QuestionHeader';
import {Segmented} from './controls/Segmented';
import {EntryIcon, type EntryIconKind} from './EntryIcon';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {GithubSourcePane} from './projects/GithubSourcePane';
import {NewProjectSheet} from './projects/NewProjectSheet';
import {ProjectList, ProjectPaneScroll, projectSelectionKey, projectTargetPath} from './projects/ProjectList';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';
import {useHardwareBack} from './useHardwareBack';

export type {ProjectSummary} from '../projects/projectTypes';

export type ProjectHubScreenProps = Readonly<{
  toolName: string;
  connected: boolean;
  githubUsername?: string;
  projects: readonly ProjectSummary[];
  localLoading?: boolean;
  localError?: string;
  loadingRepos: boolean;
  githubRepositoriesLoaded: boolean;
  githubError?: ProjectGithubError;
  cloneError?: ProjectCloneError;
  /** Map from project local path (e.g. /workspace/projects/app) to active window id for this harness. */
  runningSessionsByPath?: ReadonlyMap<string, string>;
  /** Last opened timestamp (ms) per local project name for this harness. */
  lastOpenedAtByName?: Readonly<Record<string, number>>;
  /** Optional controlled state lifted to App so unmounts preserve source, selection, and drafts. */
  pickerState?: ProjectPickerState;
  onPickerStateChange?: (
    updater: ProjectPickerState | ((prev: ProjectPickerState) => ProjectPickerState),
  ) => void;
  onBack: () => void;
  onLogin: () => void;
  onConfirmConnected: () => void;
  onRefreshRepos: () => void;
  onRetryLocal?: () => void;
  onCreateProject: (name: string) => void;
  onCloneRepo: (url: string, name: string) => void;
  onOpenProject: (project: ProjectSummary) => void;
  onSwitchToWindow?: (windowId: string) => void;
  onShowCloneOutput?: (windowId: string) => void;
  onRetryClone?: (error: ProjectCloneError) => void;
}>;

export function ProjectHubScreen({
  toolName,
  connected,
  githubUsername,
  projects,
  localLoading = false,
  localError,
  loadingRepos,
  githubRepositoriesLoaded,
  githubError,
  cloneError,
  runningSessionsByPath,
  lastOpenedAtByName,
  pickerState,
  onPickerStateChange,
  onBack,
  onLogin,
  onConfirmConnected,
  onRefreshRepos,
  onRetryLocal,
  onCreateProject,
  onCloneRepo,
  onOpenProject,
  onSwitchToWindow,
  onShowCloneOutput,
  onRetryClone,
}: ProjectHubScreenProps): React.JSX.Element {
  const theme = useTheme();
  const [internalState, setInternalState] = React.useState<ProjectPickerState>(
    INITIAL_PROJECT_PICKER_STATE,
  );
  const state = pickerState ?? internalState;

  const updateState = React.useCallback(
    (updater: ProjectPickerState | ((prev: ProjectPickerState) => ProjectPickerState)) => {
      if (onPickerStateChange !== undefined) {
        onPickerStateChange(updater);
      } else {
        setInternalState(updater);
      }
    },
    [onPickerStateChange],
  );

  const manualProjects = React.useMemo(() => {
    const local = projects.filter(project => project.remote === undefined);
    const hasTimestamps =
      (lastOpenedAtByName !== undefined && Object.keys(lastOpenedAtByName).length > 0) ||
      local.some(project => project.modifiedMs !== undefined);
    if (!hasTimestamps) return local;
    return [...local].sort((a, b) => {
      const aOpened = lastOpenedAtByName?.[a.name] ?? 0;
      const bOpened = lastOpenedAtByName?.[b.name] ?? 0;
      if (aOpened !== bOpened) return bOpened - aOpened;
      const aMod = a.modifiedMs ?? 0;
      const bMod = b.modifiedMs ?? 0;
      if (aMod !== bMod) return bMod - aMod;
      return a.name.localeCompare(b.name);
    });
  }, [lastOpenedAtByName, projects]);

  const githubProjects = React.useMemo(
    () => projects.filter(project => project.remote !== undefined),
    [projects],
  );

  const localProjectNames = React.useMemo(
    () => new Set(manualProjects.map(project => project.name)),
    [manualProjects],
  );

  const githubReady = connected || githubRepositoriesLoaded;

  const currentProjects = state.source === 'local' ? manualProjects : githubProjects;
  const selectedProject = React.useMemo(() => {
    if (state.selectedKey === undefined) return undefined;
    return currentProjects.find(project => projectSelectionKey(project) === state.selectedKey);
  }, [currentProjects, state.selectedKey]);

  const selectedAlreadyLocal =
    selectedProject !== undefined &&
    (selectedProject.remote === undefined || localProjectNames.has(selectedProject.name));
  const selectedTargetPath =
    selectedProject !== undefined ? projectTargetPath(selectedProject) : undefined;
  const runningWindowId =
    selectedTargetPath !== undefined && selectedAlreadyLocal && onSwitchToWindow !== undefined
      ? runningSessionsByPath?.get(selectedTargetPath)
      : undefined;

  const openNewSheet = React.useCallback(
    (mode: ProjectNewMode = 'folder') => {
      updateState(prev => ({...prev, newMode: mode, newSheetOpen: true}));
    },
    [updateState],
  );

  const closeNewSheet = React.useCallback(() => {
    updateState(prev => ({...prev, newSheetOpen: false}));
  }, [updateState]);

  const handleBackPress = React.useCallback(() => {
    if (state.newSheetOpen) {
      closeNewSheet();
      return true;
    }
    onBack();
    return true;
  }, [closeNewSheet, onBack, state.newSheetOpen]);

  useHardwareBack(true, handleBackPress);

  const handleSourceChange = React.useCallback(
    (source: ProjectPickerSource) => {
      updateState(prev => {
        // Arriving on This phone without a folder selected preselects the
        // last-used one, which heads the sorted local list.
        const keepSelection =
          source !== 'local' ||
          manualProjects.length === 0 ||
          (prev.selectedKey !== undefined && manualProjects.some(project => projectSelectionKey(project) === prev.selectedKey));
        return {
          ...prev,
          source,
          sourceAutoGithub: false,
          selectedKey: keepSelection ? prev.selectedKey : projectSelectionKey(manualProjects[0]),
        };
      });
    },
    [manualProjects, updateState],
  );

  const handleSelectProject = React.useCallback(
    (key: string) => {
      updateState(prev => ({...prev, sourceAutoGithub: false, selectedKey: key}));
    },
    [updateState],
  );

  const handleActivateSelected = React.useCallback(() => {
    if (selectedProject === undefined) return;
    if (runningWindowId !== undefined && onSwitchToWindow !== undefined) {
      onSwitchToWindow(runningWindowId);
      return;
    }
    onOpenProject(selectedProject);
  }, [onOpenProject, onSwitchToWindow, runningWindowId, selectedProject]);

  const handleCreateFromSheet = React.useCallback(
    (name: string) => {
      updateState(prev => ({...prev, folderDraft: '', newSheetOpen: false}));
      onCreateProject(name);
    },
    [onCreateProject, updateState],
  );

  const handleOpenExistingFromSheet = React.useCallback(
    (name: string) => {
      const existing = manualProjects.find(project => project.name === name);
      updateState(prev => ({...prev, folderDraft: '', newSheetOpen: false}));
      if (existing !== undefined) {
        onOpenProject(existing);
      } else {
        onCreateProject(name);
      }
    },
    [manualProjects, onCreateProject, onOpenProject, updateState],
  );

  const handleCloneFromSheet = React.useCallback(
    (url: string, name: string) => {
      updateState(prev => ({...prev, newSheetOpen: false}));
      onCloneRepo(url, name);
    },
    [onCloneRepo, updateState],
  );

  const handleConnectFromSheet = React.useCallback(() => {
    updateState(prev => ({...prev, newSheetOpen: false, source: 'github'}));
  }, [updateState]);

  const sourceOptions = React.useMemo(
    () => [
      {
        value: 'local' as const,
        label: 'This phone',
        count: manualProjects.length > 0 ? manualProjects.length : undefined,
        testID: 'project-tab-local',
      },
      {
        value: 'github' as const,
        label: 'GitHub',
        count: githubProjects.length > 0 ? githubProjects.length : undefined,
        testID: 'project-tab-github',
      },
    ],
    [githubProjects.length, manualProjects.length],
  );

  const isLocalEmptyFirstRun =
    state.source === 'local' &&
    !localLoading &&
    localError === undefined &&
    manualProjects.length === 0;

  const isGithubAuthBrokenEmpty =
    state.source === 'github' &&
    githubReady &&
    githubError?.authBroken === true &&
    githubProjects.length === 0;

  let actionBar: React.ReactNode = null;
  if (state.source === 'local') {
    if (localLoading && manualProjects.length === 0) {
      actionBar = null;
    } else if (!isLocalEmptyFirstRun) {
      if (selectedProject !== undefined && runningWindowId !== undefined && onSwitchToWindow !== undefined) {
        actionBar = (
          <ActionBar
            consequence={(
              <Text style={[styles.consequence, {color: theme.muted}]}>
                {`${toolName} is already running in `}
                <Text style={[styles.monoInline, {color: theme.ink}]}>{selectedProject.path}</Text>
                {'.'}
              </Text>
            )}
            left={(
              <HorusButton
                label="Open new"
                onPress={() => onOpenProject(selectedProject)}
                testID="project-open-new"
                variant="secondary"
              />
            )}
            right={(
              <HorusButton
                label="Switch to it"
                onPress={() => onSwitchToWindow(runningWindowId)}
                testID="project-switch-running"
                variant="primary"
              />
            )}
            testID="project-action-bar"
          />
        );
      } else {
        actionBar = (
          <ActionBar
            consequence={
              selectedProject !== undefined ? (
                <Text style={[styles.consequence, {color: theme.muted}]}>
                  {`Opens ${toolName} in `}
                  <Text style={[styles.monoInline, {color: theme.ink}]}>{selectedProject.path}</Text>
                </Text>
              ) : (
                'Pick a project above, or make a new one.'
              )
            }
            left={(
              <HorusButton
                label="+ New…"
                onPress={() => openNewSheet('folder')}
                testID="project-new"
                variant="secondary"
              />
            )}
            right={(
              <HorusButton
                disabled={selectedProject === undefined}
                label="Open"
                onPress={handleActivateSelected}
                testID="project-open"
                variant="primary"
              />
            )}
            testID="project-action-bar"
          />
        );
      }
    }
  } else if (!githubReady) {
    actionBar = (
      <ActionBar
        consequence="Signed in from a terminal already?"
        left={(
          <HorusButton
            disabled={loadingRepos}
            label={loadingRepos ? 'Checking…' : 'Check again'}
            loading={loadingRepos}
            onPress={onConfirmConnected}
            testID="project-hub-confirm-login"
            variant="secondary"
          />
        )}
        right={(
          <HorusButton
            disabled={loadingRepos}
            label="Connect GitHub"
            onPress={onLogin}
            testID="project-hub-login"
            variant="primary"
          />
        )}
        testID="project-action-bar"
      />
    );
  } else if (!isGithubAuthBrokenEmpty) {
    if (selectedProject !== undefined && runningWindowId !== undefined && onSwitchToWindow !== undefined) {
      actionBar = (
        <ActionBar
          consequence={(
            <Text style={[styles.consequence, {color: theme.muted}]}>
              {`${toolName} is already running in `}
              <Text style={[styles.monoInline, {color: theme.ink}]}>{selectedTargetPath}</Text>
              {'.'}
            </Text>
          )}
          left={(
            <HorusButton
              label="Open new"
              onPress={() => onOpenProject(selectedProject)}
              testID="project-open-new"
              variant="secondary"
            />
          )}
          right={(
            <HorusButton
              label="Switch to it"
              onPress={() => onSwitchToWindow(runningWindowId)}
              testID="project-switch-running"
              variant="primary"
            />
          )}
          testID="project-action-bar"
        />
      );
    } else {
      const githubConsequence: React.ReactNode =
        selectedProject === undefined ? (
          'Pick a repository above, or make a new project.'
        ) : selectedAlreadyLocal ? (
          <Text style={[styles.consequence, {color: theme.muted}]}>
            {'A folder named '}
            <Text style={[styles.monoInline, {color: theme.ink}]}>{selectedProject.name}</Text>
            {' is already here. If it’s this repo Horus reuses it; if not, nothing changes and you’ll see why.'}
          </Text>
        ) : (
          <Text style={[styles.consequence, {color: theme.muted}]}>
            {'Downloads '}
            <Text style={[styles.monoInline, {color: theme.ink}]}>{selectedProject.path}</Text>
            {' to '}
            <Text style={[styles.monoInline, {color: theme.ink}]}>{selectedTargetPath}</Text>
            {`, then opens ${toolName} in it.`}
          </Text>
        );

      actionBar = (
        <ActionBar
          consequence={githubConsequence}
          left={(
            <HorusButton
              label="+ New…"
              onPress={() => openNewSheet('clone')}
              testID="project-new"
              variant="secondary"
            />
          )}
          right={(
            <HorusButton
              disabled={selectedProject === undefined}
              label={
                selectedProject !== undefined && !selectedAlreadyLocal
                  ? 'Clone & open'
                  : 'Open'
              }
              onPress={handleActivateSelected}
              testID="project-open"
              variant="primary"
            />
          )}
          testID="project-action-bar"
        />
      );
    }
  }

  // Scrolls with whichever pane is showing: a list pane is itself the
  // scroller (FlatList), so the header rides along as its list header.
  const screenHeader = (
    <>
      <QuestionHeader
        testID="project-hub-header"
        title={`Which project should ${toolName} open?`}
      />

      <Segmented
        onChange={handleSourceChange}
        options={sourceOptions}
        role="tablist"
        style={styles.sourceTabs}
        value={state.source}
      />
    </>
  );

  const localNotices = (
    <>
      {cloneError !== undefined && cloneError.kind === 'url' ? (
        <Notice
          actions={(
            <>
              {cloneError.windowId !== undefined && onShowCloneOutput !== undefined ? (
                <HorusButton
                  compact
                  label="Show output"
                  onPress={() => onShowCloneOutput(cloneError.windowId!)}
                  testID="project-clone-show-output"
                  variant="secondary"
                />
              ) : null}
              {onRetryClone !== undefined ? (
                <HorusButton
                  compact
                  label="Try again"
                  onPress={() => onRetryClone(cloneError)}
                  testID="project-clone-retry"
                  variant="secondary"
                />
              ) : null}
            </>
          )}
          body={cloneError.message}
          style={styles.notice}
          testID="project-clone-error"
          title={`${cloneError.name} didn’t clone`}
          tone="danger"
        />
      ) : null}

      {localError !== undefined ? (
        <Notice
          actions={
            onRetryLocal !== undefined ? (
              <HorusButton
                compact
                label="Retry"
                onPress={onRetryLocal}
                testID="project-local-retry"
                variant="secondary"
              />
            ) : undefined
          }
          body={localError}
          style={styles.notice}
          testID="project-local-error"
          title="Could not read local projects"
          tone="danger"
        />
      ) : null}
    </>
  );

  let pane: React.ReactNode;
  if (state.source === 'github') {
    pane = (
      <GithubSourcePane
        cloneError={cloneError}
        connected={connected}
        githubError={githubError}
        githubRepositoriesLoaded={githubRepositoriesLoaded}
        githubUsername={githubUsername}
        header={screenHeader}
        loadingRepos={loadingRepos}
        localProjectNames={localProjectNames}
        onActivateSelected={handleActivateSelected}
        onLogin={onLogin}
        onOpenNewUrl={() => openNewSheet('clone')}
        onRefreshRepos={onRefreshRepos}
        onRetryClone={onRetryClone}
        onSelect={handleSelectProject}
        onShowCloneOutput={onShowCloneOutput}
        projects={githubProjects}
        runningSessionsByPath={runningSessionsByPath}
        selectedKey={state.selectedKey}
        toolName={toolName}
      />
    );
  } else if (manualProjects.length > 0) {
    pane = (
      <ProjectList
        header={(
          <>
            {screenHeader}
            <View style={styles.localPane}>
              {localNotices}
              <Text style={[styles.listLabel, {color: theme.subdued}]} testID="project-local-label">
                {'FOLDERS IN '}
                <Text style={[styles.listLabelPath, {color: theme.muted}]}>
                  {WORKSPACE_PROJECTS_DIRECTORY}
                </Text>
              </Text>
            </View>
          </>
        )}
        kind="local"
        lastOpenedAtByName={lastOpenedAtByName}
        onActivateSelected={handleActivateSelected}
        onSelect={handleSelectProject}
        projects={manualProjects}
        runningSessionsByPath={runningSessionsByPath}
        selectedKey={state.selectedKey}
        toolName={toolName}
      />
    );
  } else {
    pane = (
      <ProjectPaneScroll>
        {screenHeader}
        <View style={styles.localPane}>
          {localNotices}
          {localLoading ? (
            <View
              style={[
                styles.skeletonCard,
                {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
              ]}
              testID="project-local-loading">
              {[0, 1, 2].map(row => (
                <React.Fragment key={row}>
                  {row > 0 ? (
                    <View style={[styles.insetDivider, {backgroundColor: theme.borderSoft}]} />
                  ) : null}
                  <View style={styles.skeletonRow}>
                    <View style={[styles.skeletonIcon, {backgroundColor: theme.inset}]} />
                    <View style={styles.skeletonLines}>
                      <View style={[styles.skeletonTitle, {backgroundColor: theme.borderSoft}]} />
                      <View style={[styles.skeletonDetail, {backgroundColor: theme.borderSoft}]} />
                    </View>
                  </View>
                </React.Fragment>
              ))}
              <Text style={[styles.loadingCaption, {color: theme.muted}]}>
                {`Looking in ${WORKSPACE_PROJECTS_DIRECTORY}…`}
              </Text>
            </View>
          ) : localError === undefined ? (
            <View style={styles.emptyWrap} testID="project-manual-empty">
              <Text style={[styles.emptyTitle, {color: theme.ink}]} testID="project-manual-empty-title">
                You don’t have a project yet.
              </Text>
              <Text style={[styles.emptyBody, {color: theme.muted}]} testID="project-manual-empty-body">
                {`${toolName} works inside a folder in ${WORKSPACE_PROJECTS_DIRECTORY}. How do you want to start?`}
              </Text>
              <View
                style={[
                  styles.choiceList,
                  {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
                ]}>
                <ChoiceRow
                  detail="Start from scratch"
                  icon="plus"
                  label="An empty folder"
                  onPress={() => openNewSheet('folder')}
                  testID="project-manual-empty-new"
                />
                <View style={[styles.insetDivider, {backgroundColor: theme.borderSoft}]} />
                <ChoiceRow
                  detail="Clone any public repository"
                  icon="download"
                  label="A Git URL"
                  onPress={() => openNewSheet('clone')}
                  testID="project-manual-empty-url"
                />
                <View style={[styles.insetDivider, {backgroundColor: theme.borderSoft}]} />
                <ChoiceRow
                  detail={connected ? 'Pick from your repositories' : 'Sign in, then pick one'}
                  githubIcon
                  label="My GitHub repos"
                  onPress={() => handleSourceChange('github')}
                  testID="project-manual-empty-github"
                />
              </View>
            </View>
          ) : null}
        </View>
      </ProjectPaneScroll>
    );
  }

  return (
    <ScreenShell keyboardAware testID="project-hub-screen">
      <View style={styles.root}>
        {pane}

        {actionBar}

        {state.newSheetOpen ? (
          <NewProjectSheet
            folderDraft={state.folderDraft}
            localProjectNames={localProjectNames}
            mode={state.newMode}
            onCancel={closeNewSheet}
            onChangeFolderDraft={value => updateState(prev => ({...prev, folderDraft: value}))}
            onChangeMode={mode => updateState(prev => ({...prev, newMode: mode}))}
            onChangeUrlDraft={value => updateState(prev => ({...prev, urlDraft: value}))}
            onCloneRepo={handleCloneFromSheet}
            onConnectGithub={handleConnectFromSheet}
            onCreateProject={handleCreateFromSheet}
            onOpenExistingFolder={handleOpenExistingFromSheet}
            toolName={toolName}
            urlDraft={state.urlDraft}
          />
        ) : null}
      </View>
    </ScreenShell>
  );
}

type ChoiceRowProps = Readonly<{
  icon?: EntryIconKind;
  githubIcon?: boolean;
  label: string;
  detail: string;
  onPress: () => void;
  testID: string;
}>;

function ChoiceRow({
  icon,
  githubIcon = false,
  label,
  detail,
  onPress,
  testID,
}: ChoiceRowProps): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={`${label}. ${detail}`}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.choiceRow}
      testID={testID}>
      <View style={[styles.choiceIconWell, {backgroundColor: theme.accentDim}]}>
        {githubIcon ? (
          <Image
            accessibilityElementsHidden
            importantForAccessibility="no"
            resizeMode="contain"
            source={require('../../assets/ui/github-mark.png')}
            style={[styles.choiceGithubMark, {tintColor: theme.accent}]}
          />
        ) : icon !== undefined ? (
          <EntryIcon kind={icon} size={15} style={styles.choiceIconGlyph} tint={theme.accent} />
        ) : null}
      </View>
      <View style={styles.choiceCopy}>
        <Text style={[styles.choiceLabel, {color: theme.ink}]}>{label}</Text>
        <Text style={[styles.choiceDetail, {color: theme.muted}]}>{detail}</Text>
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.choiceChevron, {borderColor: theme.subdued}]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  sourceTabs: {
    marginTop: 2,
  },
  localPane: {
    marginTop: 14,
  },
  notice: {
    marginBottom: 10,
  },
  listLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.7,
    marginBottom: 7,
    marginLeft: 6,
  },
  listLabelPath: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    fontWeight: '500',
    letterSpacing: 0,
  },
  insetDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 54,
  },
  skeletonCard: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  skeletonRow: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 52,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  skeletonIcon: {
    borderRadius: 8,
    height: 30,
    marginRight: 11,
    width: 30,
  },
  skeletonLines: {
    flex: 1,
    gap: 6,
  },
  skeletonTitle: {
    borderRadius: 4,
    height: 11,
    width: '48%',
  },
  skeletonDetail: {
    borderRadius: 4,
    height: 9,
    opacity: 0.75,
    width: '70%',
  },
  loadingCaption: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    paddingBottom: 12,
    paddingHorizontal: 13,
    paddingTop: 4,
  },
  emptyWrap: {
    marginTop: 6,
  },
  emptyTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14.5,
    fontWeight: '700',
    letterSpacing: -0.1,
    marginLeft: 2,
  },
  emptyBody: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginLeft: 2,
    marginTop: 5,
  },
  choiceList: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 14,
    overflow: 'hidden',
  },
  choiceRow: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 54,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  choiceIconWell: {
    alignItems: 'center',
    borderRadius: 8,
    height: 30,
    justifyContent: 'center',
    marginRight: 11,
    width: 30,
  },
  choiceIconGlyph: {
    marginRight: 0,
  },
  choiceGithubMark: {
    height: 15,
    width: 15,
  },
  choiceCopy: {
    flex: 1,
    minWidth: 0,
  },
  choiceLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 13.5,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  choiceDetail: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 1.5,
  },
  choiceChevron: {
    borderRightWidth: 1.6,
    borderTopWidth: 1.6,
    height: 6.5,
    marginLeft: 10,
    marginRight: 2,
    transform: [{rotate: '45deg'}],
    width: 6.5,
  },
  consequence: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
  },
  monoInline: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
  },
});
