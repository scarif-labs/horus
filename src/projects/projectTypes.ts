export type ProjectSummary = Readonly<{
  name: string;
  path: string;
  remote?: string;
  modifiedMs?: number;
}>;

export type ProjectPickerSource = 'local' | 'github';
export type ProjectNewMode = 'folder' | 'clone';

export type ProjectGithubError = Readonly<{
  message: string;
  authBroken: boolean;
}>;

export type ProjectCloneError = Readonly<{
  name: string;
  source: string;
  kind: 'github' | 'url';
  windowId?: string;
  message: string;
}>;

export type ProjectPickerState = Readonly<{
  source: ProjectPickerSource;
  /**
   * The GitHub tab was chosen only because no local folders were known yet
   * (they load after the picker opens). Cleared once the user picks a tab.
   */
  sourceAutoGithub?: boolean;
  selectedKey?: string;
  newSheetOpen: boolean;
  newMode: ProjectNewMode;
  folderDraft: string;
  urlDraft: string;
}>;

export const INITIAL_PROJECT_PICKER_STATE: ProjectPickerState = {
  source: 'local',
  newSheetOpen: false,
  newMode: 'folder',
  folderDraft: '',
  urlDraft: '',
};

/**
 * Picker state once /workspace/projects has been listed: keep a valid local
 * selection, otherwise preselect `preferredKey` (the harness's last-used
 * folder). A GitHub tab that was only a fallback for "no folders yet" switches
 * back to This phone.
 */
export function pickerStateAfterLocalRefresh(
  prev: ProjectPickerState,
  localKeys: ReadonlySet<string>,
  preferredKey: string | undefined,
): ProjectPickerState {
  if (prev.source === 'github') {
    if (prev.sourceAutoGithub !== true || preferredKey === undefined) return prev;
    return {...prev, source: 'local', sourceAutoGithub: false, selectedKey: preferredKey};
  }
  if (prev.selectedKey !== undefined && localKeys.has(prev.selectedKey)) return prev;
  return {...prev, selectedKey: preferredKey};
}
