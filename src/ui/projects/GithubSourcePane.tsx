import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import type {ProjectCloneError, ProjectGithubError, ProjectSummary} from '../../projects/projectTypes';
import {HorusButton} from '../controls/HorusButton';
import {Notice} from '../controls/Notice';
import {EntryIcon} from '../EntryIcon';
import {InteractivePressable as Pressable} from '../InteractivePressable';
import {UI_FONT_FAMILY} from '../typography';
import {ProjectList, ProjectPaneScroll} from './ProjectList';

export type GithubSourcePaneProps = Readonly<{
  /** The screen's header; the pane owns the scroller, so it scrolls with the pane. */
  header?: React.ReactNode;
  toolName: string;
  connected: boolean;
  githubUsername?: string;
  projects: readonly ProjectSummary[];
  localProjectNames: ReadonlySet<string>;
  runningSessionsByPath?: ReadonlyMap<string, string>;
  loadingRepos: boolean;
  githubRepositoriesLoaded: boolean;
  githubError?: ProjectGithubError;
  cloneError?: ProjectCloneError;
  selectedKey?: string;
  onSelect: (key: string) => void;
  onActivateSelected: () => void;
  onLogin: () => void;
  onRefreshRepos: () => void;
  onOpenNewUrl: () => void;
  onShowCloneOutput?: (windowId: string) => void;
  onRetryClone?: (error: ProjectCloneError) => void;
}>;

export function GithubSourcePane({
  header,
  toolName,
  connected,
  githubUsername,
  projects,
  localProjectNames,
  runningSessionsByPath,
  loadingRepos,
  githubRepositoriesLoaded,
  githubError,
  cloneError,
  selectedKey,
  onSelect,
  onActivateSelected,
  onLogin,
  onRefreshRepos,
  onOpenNewUrl,
  onShowCloneOutput,
  onRetryClone,
}: GithubSourcePaneProps): React.JSX.Element {
  const theme = useTheme();
  const githubReady = connected || githubRepositoriesLoaded;

  if (!githubReady) {
    return (
      <ProjectPaneScroll>
        {header}
        <View style={styles.pane}>
          {githubError !== undefined ? (
            <Notice
              body={githubError.message}
              style={styles.notice}
              testID="project-github-error"
              title="Could not check GitHub"
              tone="danger"
            />
          ) : null}

          <View
            style={[
              styles.card,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}
            testID="project-github-signin">
            <Text style={[styles.cardTitle, {color: theme.ink}]} testID="project-github-status">
              {loadingRepos ? 'Checking GitHub…' : 'GitHub isn’t connected'}
            </Text>
            <Text style={[styles.cardBody, {color: theme.muted}]}>
              Connect it to list your repositories. Horus opens a sign-in terminal (gh auth login):
            </Text>
            <View style={styles.steps}>
              <StepRow index="1" text="Press Enter to accept each suggested answer." />
              <StepRow index="2" text="Horus copies the 8-character code to your clipboard." />
              <StepRow index="3" text="Your browser opens GitHub: paste the code and approve." />
            </View>
            <Text style={[styles.cardOutro, {color: theme.muted}]}>
              Then you come back here.
            </Text>
          </View>

          <View style={styles.publicTipRow}>
            <Text style={[styles.publicTip, {color: theme.muted}]}>
              Public repo? New… › From URL works without signing in.
            </Text>
            <HorusButton
              compact
              label="From URL ›"
              onPress={onOpenNewUrl}
              style={styles.publicTipButton}
              testID="project-github-public-url"
              variant="quiet"
            />
          </View>
        </View>
      </ProjectPaneScroll>
    );
  }

  // Rows already on screen (cached, or the first pages of a load) get counted.
  const showCount = githubRepositoriesLoaded || projects.length > 0;
  const countLabel = `${projects.length} ${projects.length === 1 ? 'repo' : 'repos'}`;
  const statusText =
    githubUsername !== undefined
      ? showCount
        ? `@${githubUsername} · ${countLabel}`
        : `@${githubUsername} · Connected`
      : showCount
        ? `Connected · ${countLabel}`
        : 'Connected';

  const paneTop = (
    <>
      <View style={styles.statusRow}>
        <Text
          numberOfLines={1}
          style={[styles.statusText, {color: theme.subdued}]}
          testID="project-github-status">
          {statusText}
        </Text>
        <Pressable
          accessibilityLabel={loadingRepos ? 'Refreshing GitHub repositories' : 'Refresh GitHub repositories'}
          accessibilityRole="button"
          accessibilityState={{busy: loadingRepos, disabled: loadingRepos}}
          disabled={loadingRepos}
          hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
          onPress={onRefreshRepos}
          style={[
            styles.refreshPill,
            {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            loadingRepos && styles.disabled,
          ]}
          testID="project-github-refresh">
          {loadingRepos ? (
            <ActivityIndicator color={theme.accent} size="small" />
          ) : (
            <EntryIcon kind="refresh" size={12} style={styles.refreshIcon} tint={theme.accent} />
          )}
          <Text style={[styles.refreshText, {color: theme.accent}]}>
            {loadingRepos ? 'Refreshing…' : 'Refresh'}
          </Text>
        </Pressable>
      </View>

      {githubError !== undefined ? (
        <Notice
          actions={
            githubError.authBroken ? (
              <>
                <HorusButton
                  compact
                  label="Sign in again"
                  onPress={onLogin}
                  testID="project-hub-login"
                  variant={projects.length === 0 ? 'primary' : 'secondary'}
                />
                <HorusButton
                  compact
                  disabled={loadingRepos}
                  label="Retry"
                  onPress={onRefreshRepos}
                  testID="project-github-error-retry"
                  variant="secondary"
                />
              </>
            ) : (
              <HorusButton
                compact
                disabled={loadingRepos}
                label="Retry"
                onPress={onRefreshRepos}
                testID="project-github-error-retry"
                variant="secondary"
              />
            )
          }
          body={
            githubError.authBroken && githubUsername !== undefined
              ? `Your saved sign-in for @${githubUsername} no longer works. ${githubError.message}`
              : githubError.message
          }
          style={styles.notice}
          testID="project-github-error"
          title={githubError.authBroken ? 'GitHub stopped answering' : 'Could not load repositories'}
          tone="danger"
        />
      ) : null}

      {cloneError !== undefined && cloneError.kind === 'github' ? (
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
    </>
  );

  if (projects.length > 0) {
    return (
      <ProjectList
        header={(
          <>
            {header}
            <View style={styles.pane}>{paneTop}</View>
          </>
        )}
        kind="github"
        localProjectNames={localProjectNames}
        onActivateSelected={onActivateSelected}
        onSelect={onSelect}
        projects={projects}
        runningSessionsByPath={runningSessionsByPath}
        selectedKey={selectedKey}
        toolName={toolName}
      />
    );
  }

  return (
    <ProjectPaneScroll>
      {header}
      <View style={styles.pane}>
        {paneTop}
        {loadingRepos ? (
          <View
            style={[
              styles.skeletonCard,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}
            testID="project-github-loading">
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
              Asking GitHub for your repositories (up to 30 s)…
            </Text>
          </View>
        ) : githubRepositoriesLoaded ? (
          <View
            style={[
              styles.card,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}
            testID="project-github-empty">
            <Text style={[styles.cardTitle, {color: theme.ink}]} testID="project-github-empty-title">
              No repositories found
            </Text>
            <Text style={[styles.cardBody, {color: theme.muted}]} testID="project-github-empty-body">
              {githubUsername !== undefined
                ? `No repositories on @${githubUsername} yet. New… › From URL clones any public repo.`
                : 'This GitHub login has no accessible repositories yet. New… › From URL clones any public repo.'}
            </Text>
          </View>
        ) : githubError === undefined ? (
          <View
            style={[
              styles.card,
              {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
            ]}
            testID="project-github-unloaded">
            <Text style={[styles.cardBody, {color: theme.muted}]}>
              Tap Refresh to load your repositories.
            </Text>
          </View>
        ) : (
          <View style={styles.publicTipRow}>
            <Text style={[styles.publicTip, {color: theme.muted}]}>
              Public repo? New… › From URL works without signing in.
            </Text>
            <HorusButton
              compact
              label="From URL ›"
              onPress={onOpenNewUrl}
              style={styles.publicTipButton}
              testID="project-github-public-url"
              variant="quiet"
            />
          </View>
        )}
      </View>
    </ProjectPaneScroll>
  );
}

function StepRow({index, text}: Readonly<{index: string; text: string}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <View style={styles.stepRow}>
      <View style={[styles.stepBadge, {backgroundColor: theme.accentDim}]}>
        <Text style={[styles.stepNumber, {color: theme.accent}]}>{index}</Text>
      </View>
      <Text style={[styles.stepText, {color: theme.ink}]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pane: {
    marginTop: 12,
  },
  notice: {
    marginBottom: 10,
  },
  statusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
    minHeight: 32,
  },
  statusText: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    marginLeft: 6,
    marginRight: 8,
  },
  refreshPill: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 5,
    minHeight: 30,
    paddingHorizontal: 10,
  },
  refreshIcon: {
    marginRight: 0,
  },
  refreshText: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.55,
  },
  card: {
    borderRadius: 13,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  cardTitle: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  cardBody: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 5,
  },
  steps: {
    gap: 9,
    marginTop: 12,
  },
  stepRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 10,
  },
  stepBadge: {
    alignItems: 'center',
    borderRadius: 11,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  stepNumber: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
  },
  stepText: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    paddingTop: 2,
  },
  cardOutro: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 11,
  },
  publicTipRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginHorizontal: 4,
    marginTop: 10,
  },
  publicTip: {
    flex: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11.5,
    lineHeight: 16,
    minWidth: 180,
  },
  publicTipButton: {
    marginLeft: 4,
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
});
