import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useTheme} from '../../desktop/ThemeContext';
import {WORKSPACE_PROJECTS_DIRECTORY} from '../../projects/projectCommands';
import type {ProjectNewMode} from '../../projects/projectTypes';
import {validateCloneUrl, validateProjectFolderName} from '../../projects/projectValidation';
import {ActionBar} from '../controls/ActionBar';
import {HorusButton} from '../controls/HorusButton';
import {Notice} from '../controls/Notice';
import {Segmented} from '../controls/Segmented';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from '../typography';

export type NewProjectSheetProps = Readonly<{
  toolName: string;
  mode: ProjectNewMode;
  folderDraft: string;
  urlDraft: string;
  localProjectNames: ReadonlySet<string>;
  onChangeMode: (mode: ProjectNewMode) => void;
  onChangeFolderDraft: (value: string) => void;
  onChangeUrlDraft: (value: string) => void;
  onCancel: () => void;
  onCreateProject: (name: string) => void;
  onOpenExistingFolder: (name: string) => void;
  onCloneRepo: (url: string, name: string) => void;
  onConnectGithub: () => void;
}>;

const MODE_OPTIONS = [
  {value: 'folder' as const, label: 'Empty folder', testID: 'project-new-mode-folder'},
  {value: 'clone' as const, label: 'From URL', testID: 'project-new-mode-clone'},
] as const;

export function NewProjectSheet({
  toolName,
  mode,
  folderDraft,
  urlDraft,
  localProjectNames,
  onChangeMode,
  onChangeFolderDraft,
  onChangeUrlDraft,
  onCancel,
  onCreateProject,
  onOpenExistingFolder,
  onCloneRepo,
  onConnectGithub,
}: NewProjectSheetProps): React.JSX.Element {
  const theme = useTheme();
  const [folderFocused, setFolderFocused] = React.useState(false);
  const [urlFocused, setUrlFocused] = React.useState(false);
  const [folderTouched, setFolderTouched] = React.useState(false);
  const [urlTouched, setUrlTouched] = React.useState(false);

  const folderValidation = validateProjectFolderName(folderDraft);
  const urlValidation = validateCloneUrl(urlDraft);

  const folderAlreadyExists =
    folderValidation.valid && localProjectNames.has(folderValidation.name);
  // A space or slash can never become valid, so say so while typing; "." and
  // ".." may still be the start of a name like ".config".
  const folderDraftTrimmed = folderDraft.trim();
  const folderInvalidWhileTyping =
    folderDraftTrimmed.length > 0 && folderDraftTrimmed !== '.' && folderDraftTrimmed !== '..';
  const showFolderError = (folderTouched || folderInvalidWhileTyping) && !folderValidation.valid;

  const isCredentialUrl = !urlValidation.valid && urlValidation.reason === 'credentials';
  const showUrlError = isCredentialUrl || (urlTouched && !urlValidation.valid);

  const handleModeChange = React.useCallback(
    (next: ProjectNewMode) => {
      setFolderTouched(false);
      setUrlTouched(false);
      onChangeMode(next);
    },
    [onChangeMode],
  );

  const handleSubmitFolder = React.useCallback(() => {
    setFolderTouched(true);
    const check = validateProjectFolderName(folderDraft);
    if (!check.valid) return;
    if (localProjectNames.has(check.name)) {
      onOpenExistingFolder(check.name);
      return;
    }
    onCreateProject(check.name);
  }, [folderDraft, localProjectNames, onCreateProject, onOpenExistingFolder]);

  const handleSubmitUrl = React.useCallback(() => {
    setUrlTouched(true);
    const check = validateCloneUrl(urlDraft);
    if (!check.valid) return;
    onCloneRepo(check.url, check.repoName);
  }, [onCloneRepo, urlDraft]);

  const folderPrimaryDisabled = folderDraftTrimmed.length === 0 || showFolderError;
  const urlPrimaryDisabled =
    urlDraft.trim().length === 0 ||
    isCredentialUrl ||
    (urlTouched && !urlValidation.valid);

  let consequence: React.ReactNode;
  if (mode === 'folder') {
    if (folderValidation.valid) {
      const target = `${WORKSPACE_PROJECTS_DIRECTORY}/${folderValidation.name}`;
      consequence = folderAlreadyExists ? (
        <Text style={[styles.consequence, {color: theme.muted}]}>
          {`Opens ${toolName} in the existing `}
          <Text style={[styles.monoInline, {color: theme.ink}]}>{target}</Text>
          {' folder.'}
        </Text>
      ) : (
        <Text style={[styles.consequence, {color: theme.muted}]}>
          {'Creates '}
          <Text style={[styles.monoInline, {color: theme.ink}]}>{target}</Text>
          {` and starts ${toolName} in it.`}
        </Text>
      );
    } else if (showFolderError) {
      consequence = 'Fix the folder name to continue.';
    } else {
      consequence = `Created in ${WORKSPACE_PROJECTS_DIRECTORY}.`;
    }
  } else if (urlValidation.valid) {
    const target = `${WORKSPACE_PROJECTS_DIRECTORY}/${urlValidation.repoName}`;
    consequence = localProjectNames.has(urlValidation.repoName) ? (
      <Text style={[styles.consequence, {color: theme.muted}]}>
        {'Folder '}
        <Text style={[styles.monoInline, {color: theme.ink}]}>{target}</Text>
        {' already exists. Horus reuses it if it matches, or stops without changes.'}
      </Text>
    ) : (
      <Text style={[styles.consequence, {color: theme.muted}]}>
        {'Clones into '}
        <Text style={[styles.monoInline, {color: theme.ink}]}>{target}</Text>
        {`, then opens ${toolName} there.`}
      </Text>
    );
  } else if (isCredentialUrl) {
    consequence = 'Remove the token or connect GitHub to continue.';
  } else if (showUrlError) {
    consequence = 'Fix the Git URL to continue.';
  } else {
    consequence = 'HTTPS or SSH. The folder takes the repository name.';
  }

  return (
    <View
      collapsable={false}
      style={[styles.backdrop, {backgroundColor: theme.modalScrim}]}
      testID="project-new-sheet">
      <Pressable
        accessibilityLabel="Close new project sheet"
        accessibilityRole="button"
        onPress={onCancel}
        style={styles.dismissArea}
      />
      <View
        collapsable={false}
        style={[
          styles.card,
          {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft},
        ]}>
        <View style={styles.handleWrap}>
          <View style={[styles.handle, {backgroundColor: theme.borderSolid}]} />
        </View>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          style={styles.scroll}>
          <Text style={[styles.headline, {color: theme.ink}]}>
            {`New project for ${toolName}`}
          </Text>

          <Segmented
            onChange={handleModeChange}
            options={MODE_OPTIONS}
            role="tablist"
            style={styles.segmented}
            value={mode}
          />

          {mode === 'folder' ? (
            <View style={styles.fieldGroup}>
              <View style={styles.labelRow}>
                <Text style={[styles.fieldLabelInline, {color: theme.ink}]}>Folder name</Text>
                <Text
                  accessibilityLabel={`${folderDraft.length} of 48 characters used`}
                  style={[styles.counter, {color: theme.subdued}]}
                  testID="project-new-name-count">
                  {`${folderDraft.length}/48`}
                </Text>
              </View>
              <TextInput
                accessibilityLabel="New project folder name"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={48}
                onBlur={() => {
                  setFolderFocused(false);
                  if (folderDraft.length > 0) setFolderTouched(true);
                }}
                onChangeText={onChangeFolderDraft}
                onFocus={() => setFolderFocused(true)}
                onSubmitEditing={handleSubmitFolder}
                placeholder="my-project"
                placeholderTextColor={theme.subdued}
                returnKeyType="go"
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.inset,
                    borderColor: showFolderError
                      ? theme.danger
                      : folderFocused
                        ? theme.accent
                        : theme.borderSoft,
                    borderWidth: showFolderError || folderFocused ? 1.5 : StyleSheet.hairlineWidth,
                    color: theme.ink,
                  },
                ]}
                testID="project-new-name"
                value={folderDraft}
              />

              {showFolderError && !folderValidation.valid ? (
                <Notice
                  actions={
                    folderValidation.suggestion !== undefined ? (
                      <HorusButton
                        compact
                        label={`Use “${folderValidation.suggestion}”`}
                        onPress={() => {
                          onChangeFolderDraft(folderValidation.suggestion!);
                          setFolderTouched(true);
                        }}
                        testID="project-use-suggestion"
                        variant="secondary"
                      />
                    ) : undefined
                  }
                  body={folderValidation.message}
                  bodyTestID="project-error"
                  style={styles.notice}
                  testID="project-error-notice"
                  title="Invalid folder name"
                  tone="danger"
                />
              ) : null}

              {folderAlreadyExists && folderValidation.valid ? (
                <Notice
                  body={`A folder named ${folderValidation.name} already exists in ${WORKSPACE_PROJECTS_DIRECTORY}.`}
                  style={styles.notice}
                  testID="project-existing-folder-notice"
                  title="Folder already exists"
                  tone="info"
                />
              ) : null}
            </View>
          ) : (
            <View style={styles.fieldGroup}>
              <Text style={[styles.fieldLabel, {color: theme.ink}]}>Git URL</Text>
              <TextInput
                accessibilityLabel="Git repository URL"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                maxLength={256}
                onBlur={() => {
                  setUrlFocused(false);
                  if (urlDraft.length > 0) setUrlTouched(true);
                }}
                onChangeText={onChangeUrlDraft}
                onFocus={() => setUrlFocused(true)}
                onSubmitEditing={handleSubmitUrl}
                placeholder="https://github.com/org/repo"
                placeholderTextColor={theme.subdued}
                returnKeyType="go"
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.inset,
                    borderColor: showUrlError
                      ? theme.danger
                      : urlFocused
                        ? theme.accent
                        : theme.borderSoft,
                    borderWidth: showUrlError || urlFocused ? 1.5 : StyleSheet.hairlineWidth,
                    color: theme.ink,
                  },
                ]}
                testID="project-repo-url"
                value={urlDraft}
              />

              {showUrlError && !urlValidation.valid ? (
                <Notice
                  actions={
                    isCredentialUrl ? (
                      <>
                        {urlValidation.strippedUrl !== undefined ? (
                          <HorusButton
                            compact
                            label="Remove token"
                            onPress={() => {
                              onChangeUrlDraft(urlValidation.strippedUrl!);
                              setUrlTouched(false);
                            }}
                            testID="project-remove-token"
                            variant="secondary"
                          />
                        ) : null}
                        <HorusButton
                          compact
                          label="Connect"
                          onPress={onConnectGithub}
                          testID="project-error-connect"
                          variant="secondary"
                        />
                      </>
                    ) : undefined
                  }
                  body={urlValidation.message}
                  bodyTestID="project-error"
                  style={styles.notice}
                  testID="project-error-notice"
                  title={isCredentialUrl ? 'Token found in URL' : 'Check the Git URL'}
                  tone="danger"
                />
              ) : null}

              {urlValidation.valid && urlValidation.isSsh ? (
                <Notice
                  body="SSH needs a key in Linux. For private GitHub repos, connect GitHub instead."
                  style={styles.notice}
                  testID="project-ssh-notice"
                  title="SSH repository"
                  tone="warning"
                />
              ) : null}
            </View>
          )}
        </ScrollView>

        <ActionBar
          consequence={consequence}
          left={(
            <HorusButton
              label="Cancel"
              onPress={onCancel}
              testID="project-new-cancel"
              variant="secondary"
            />
          )}
          right={
            mode === 'folder' ? (
              <HorusButton
                disabled={folderPrimaryDisabled}
                label={
                  folderAlreadyExists && folderValidation.valid
                    ? `Open ${folderValidation.name}`
                    : 'Create & open'
                }
                onPress={handleSubmitFolder}
                testID="project-create"
                variant="primary"
              />
            ) : (
              <HorusButton
                disabled={urlPrimaryDisabled}
                label="Clone & open"
                onPress={handleSubmitUrl}
                testID="project-clone"
                variant="primary"
              />
            )
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    bottom: 0,
    justifyContent: 'flex-end',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 30,
  },
  dismissArea: {
    flex: 1,
    minHeight: 28,
  },
  card: {
    borderBottomWidth: 0,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  handleWrap: {
    alignItems: 'center',
    paddingBottom: 2,
    paddingTop: 9,
  },
  handle: {
    borderRadius: 2,
    height: 3.5,
    width: 34,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingBottom: 14,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  headline: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    lineHeight: 20,
  },
  segmented: {
    marginTop: 11,
  },
  fieldGroup: {
    marginTop: 14,
  },
  labelRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  fieldLabelInline: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
  },
  fieldLabel: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 6,
  },
  counter: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
  },
  input: {
    borderRadius: 10,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 12.5,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  notice: {
    marginTop: 10,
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
