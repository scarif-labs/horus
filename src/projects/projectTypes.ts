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
