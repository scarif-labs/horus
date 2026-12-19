import React from 'react';
import {PixelRatio, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {ProjectHubScreen, type ProjectHubScreenProps} from '../src/ui/ProjectHubScreen';
import {filterProjects, projectRowHeight} from '../src/ui/projects/ProjectList';
import {
  INITIAL_PROJECT_PICKER_STATE,
  pickerStateAfterLocalRefresh,
  type ProjectPickerState,
} from '../src/projects/projectTypes';

const noop = () => undefined;

async function renderHub(
  props: Partial<ProjectHubScreenProps>,
): Promise<ReactTestRenderer.ReactTestRenderer> {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <ProjectHubScreen
        connected={false}
        githubRepositoriesLoaded={false}
        loadingRepos={false}
        onBack={noop}
        onCloneRepo={noop}
        onConfirmConnected={noop}
        onCreateProject={noop}
        onLogin={noop}
        onOpenProject={noop}
        onRefreshRepos={noop}
        projects={[]}
        toolName="OpenCode"
        {...props}
      />,
    );
  });
  return renderer;
}

async function press(renderer: ReactTestRenderer.ReactTestRenderer, testID: string): Promise<void> {
  await ReactTestRenderer.act(async () => {
    const targets = renderer.root.findAll(
      node => node.props.testID === testID && typeof node.props.onPress === 'function',
    );
    expect(targets.length).toBeGreaterThan(0);
    targets[0].props.onPress();
  });
}

const isSelected = (renderer: ReactTestRenderer.ReactTestRenderer, testID: string) =>
  renderer.root.findAll(
    node => node.props.testID === testID && node.props.accessibilityState !== undefined,
  )[0]?.props.accessibilityState.selected;

const exists = (renderer: ReactTestRenderer.ReactTestRenderer, testID: string) =>
  renderer.root.findAllByProps({testID}).length > 0;

function textInside(node: ReactTestRenderer.ReactTestInstance): string {
  return node
    .findAllByType(Text)
    .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')))
    .join(' ');
}

describe('ProjectHubScreen (Direction A Open Panel)', () => {
  test('uses QuestionHeader without duplicate BrandHeader and shows 3 first-run choices when empty', async () => {
    const renderer = await renderHub({toolName: 'Claude Code'});

    const header = renderer.root.findByProps({testID: 'project-hub-header'});
    expect(textInside(header)).toContain('Which project should Claude Code open?');
    expect(exists(renderer, 'project-hub-back')).toBe(false);

    expect(isSelected(renderer, 'project-tab-local')).toBe(true);
    expect(renderer.root.findByProps({testID: 'project-manual-empty-title'}).props.children).toBe(
      'You don’t have a project yet.',
    );
    expect(exists(renderer, 'project-action-bar')).toBe(false);
    expect(exists(renderer, 'project-manual-empty-new')).toBe(true);
    expect(exists(renderer, 'project-manual-empty-url')).toBe(true);
    expect(exists(renderer, 'project-manual-empty-github')).toBe(true);

    // "An empty folder" opens the New sheet in folder mode.
    await press(renderer, 'project-manual-empty-new');
    expect(exists(renderer, 'project-new-sheet')).toBe(true);
    expect(exists(renderer, 'project-new-name')).toBe(true);

    await press(renderer, 'project-new-cancel');
    expect(exists(renderer, 'project-new-sheet')).toBe(false);

    // "A Git URL" opens the New sheet directly in URL mode.
    await press(renderer, 'project-manual-empty-url');
    expect(exists(renderer, 'project-repo-url')).toBe(true);

    await press(renderer, 'project-new-cancel');
    // "My GitHub repos" switches to the GitHub source.
    await press(renderer, 'project-manual-empty-github');
    expect(isSelected(renderer, 'project-tab-github')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('shows local loading skeleton without false empty state, and surfaces local read errors with Retry', async () => {
    const onRetryLocal = jest.fn();
    const loadingRenderer = await renderHub({localLoading: true});
    expect(exists(loadingRenderer, 'project-local-loading')).toBe(true);
    expect(exists(loadingRenderer, 'project-manual-empty')).toBe(false);
    await ReactTestRenderer.act(async () => {
      loadingRenderer.unmount();
    });

    const errRenderer = await renderHub({
      localError: 'Could not read projects.',
      onRetryLocal,
    });
    expect(exists(errRenderer, 'project-local-error')).toBe(true);
    expect(exists(errRenderer, 'project-manual-empty')).toBe(false);
    await press(errRenderer, 'project-local-retry');
    expect(onRetryLocal).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => {
      errRenderer.unmount();
    });
  });

  test('uses select-then-Open and tap-again-to-open for local and GitHub projects', async () => {
    const onOpenProject = jest.fn();
    const onRefreshRepos = jest.fn();
    const manualProject = {name: 'notes', path: '/workspace/projects/notes'};
    const sharedProject = {name: 'horus-site', path: '/workspace/projects/horus-site'};
    const githubProject = {
      name: 'hello-world',
      path: 'octocat/hello-world',
      remote: 'https://github.com/octocat/hello-world.git',
    };
    const githubLocal = {
      name: 'horus-site',
      path: '0x1379/horus-site',
      remote: 'https://github.com/0x1379/horus-site.git',
    };

    const renderer = await renderHub({
      connected: true,
      githubRepositoriesLoaded: true,
      githubUsername: '0x1379',
      onOpenProject,
      onRefreshRepos,
      projects: [manualProject, sharedProject, githubProject, githubLocal],
      toolName: 'Claude Code',
    });

    // Select first local project: does NOT open yet, shows consequence in ActionBar.
    await press(renderer, 'project-notes');
    expect(onOpenProject).not.toHaveBeenCalled();
    expect(exists(renderer, 'project-notes-selected')).toBe(true);
    expect(textInside(renderer.root.findByProps({testID: 'project-action-bar'}))).toContain(
      '/workspace/projects/notes',
    );

    // Primary button opens the selected project.
    await press(renderer, 'project-open');
    expect(onOpenProject).toHaveBeenNthCalledWith(1, manualProject);

    // Tapping an already-selected row again also opens it.
    await press(renderer, 'project-notes');
    expect(onOpenProject).toHaveBeenNthCalledWith(2, manualProject);

    // Switch to GitHub source.
    await press(renderer, 'project-tab-github');
    expect(renderer.root.findByProps({testID: 'project-github-status'}).props.children).toBe(
      '@0x1379 · 2 repos',
    );
    expect(exists(renderer, 'project-horus-site-local-badge')).toBe(true);

    // Refresh uses its own testID (distinct from project-hub-confirm-login).
    await press(renderer, 'project-github-refresh');
    expect(onRefreshRepos).toHaveBeenCalledTimes(1);

    // Select non-local GitHub repo -> primary label is "Clone & open".
    await press(renderer, 'project-hello-world');
    expect(textInside(renderer.root.findByProps({testID: 'project-open'}))).toContain('Clone & open');
    await press(renderer, 'project-open');
    expect(onOpenProject).toHaveBeenNthCalledWith(3, githubProject);

    // Select already-on-phone GitHub repo -> primary label is "Open" and consequence explains reuse.
    await press(renderer, 'project-horus-site');
    expect(textInside(renderer.root.findByProps({testID: 'project-open'}))).toContain('Open');
    expect(textInside(renderer.root.findByProps({testID: 'project-action-bar'}))).toContain(
      'already here',
    );

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('shows running badge and Switch to it action when the selected project already has a session', async () => {
    const onOpenProject = jest.fn();
    const onSwitchToWindow = jest.fn();
    const project = {name: 'todo-app', path: '/workspace/projects/todo-app'};
    const runningSessionsByPath = new Map([['/workspace/projects/todo-app', 'win-term-7']]);

    const renderer = await renderHub({
      onOpenProject,
      onSwitchToWindow,
      projects: [project],
      runningSessionsByPath,
      toolName: 'Claude Code',
    });

    expect(exists(renderer, 'project-todo-app-running')).toBe(true);
    await press(renderer, 'project-todo-app');
    expect(exists(renderer, 'project-switch-running')).toBe(true);
    expect(exists(renderer, 'project-open-new')).toBe(true);

    await press(renderer, 'project-switch-running');
    expect(onSwitchToWindow).toHaveBeenCalledWith('win-term-7');
    expect(onOpenProject).not.toHaveBeenCalled();

    // Tap again on selected running row also switches to it.
    await press(renderer, 'project-todo-app');
    expect(onSwitchToWindow).toHaveBeenCalledTimes(2);

    // "Open new" explicitly starts a second session.
    await press(renderer, 'project-open-new');
    expect(onOpenProject).toHaveBeenCalledWith(project);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('shows filter input when a source has more than 8 projects', async () => {
    const projects = Array.from({length: 9}, (_, i) => ({
      name: `proj-${i + 1}`,
      path: `/workspace/projects/proj-${i + 1}`,
    }));
    const renderer = await renderHub({projects});
    expect(exists(renderer, 'project-filter-input')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-filter-input'}).props.onChangeText('proj-9');
    });
    expect(exists(renderer, 'project-proj-9')).toBe(true);
    expect(exists(renderer, 'project-proj-1')).toBe(false);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('validates new folder names with one-tap suggestion, existing folder detection, and URL token removal', async () => {
    const onCreateProject = jest.fn();
    const onCloneRepo = jest.fn();
    const onOpenProject = jest.fn();
    const existing = {name: 'notes', path: '/workspace/projects/notes'};

    const renderer = await renderHub({
      onCloneRepo,
      onCreateProject,
      onOpenProject,
      projects: [existing],
      toolName: 'Claude Code',
    });

    await press(renderer, 'project-new');
    const nameInput = () => renderer.root.findByProps({testID: 'project-new-name'});
    const count = () => renderer.root.findByProps({testID: 'project-new-name-count'});
    expect(nameInput().props.maxLength).toBe(48);
    expect(count().props.children).toBe('0/48');

    // "." may become ".config": no error while typing it.
    await ReactTestRenderer.act(async () => {
      nameInput().props.onChangeText('.');
    });
    expect(exists(renderer, 'project-error')).toBe(false);

    // Invalid name with space -> suggestion button fixes it.
    await ReactTestRenderer.act(async () => {
      nameInput().props.onChangeText('my app');
    });
    expect(count().props.children).toBe('6/48');
    // Shown while typing, before blur, and Create is off.
    expect(renderer.root.findByProps({testID: 'project-error'}).props.children).toContain('No spaces');
    expect(renderer.root.findByProps({testID: 'project-create'}).props.disabled).toBe(true);
    await press(renderer, 'project-use-suggestion');
    expect(nameInput().props.value).toBe('my-app');
    expect(exists(renderer, 'project-error')).toBe(false);

    await ReactTestRenderer.act(async () => {
      nameInput().props.onChangeText('../x');
    });
    expect(exists(renderer, 'project-error')).toBe(true);
    await ReactTestRenderer.act(async () => {
      nameInput().props.onChangeText('my-app');
    });

    await press(renderer, 'project-create');
    expect(onCreateProject).toHaveBeenCalledWith('my-app');
    expect(exists(renderer, 'project-new-sheet')).toBe(false);

    // Reopen and type an already-existing folder name -> primary becomes "Open notes".
    await press(renderer, 'project-new');
    await ReactTestRenderer.act(async () => {
      nameInput().props.onChangeText('notes');
    });
    expect(exists(renderer, 'project-existing-folder-notice')).toBe(true);
    expect(textInside(renderer.root.findByProps({testID: 'project-create'}))).toContain('Open notes');
    await press(renderer, 'project-create');
    expect(onOpenProject).toHaveBeenCalledWith(existing);

    // Reopen in URL mode: embedded token triggers immediate Notice with Remove token & Connect.
    await press(renderer, 'project-new');
    await press(renderer, 'project-new-mode-clone');
    expect(exists(renderer, 'project-new-name-count')).toBe(false);

    await ReactTestRenderer.act(async () => {
      renderer.root
        .findByProps({testID: 'project-repo-url'})
        .props.onChangeText('https://ghp_secret@github.com/octocat/private.git');
    });
    expect(renderer.root.findByProps({testID: 'project-error'}).props.children).toContain('token');
    await press(renderer, 'project-remove-token');
    expect(renderer.root.findByProps({testID: 'project-repo-url'}).props.value).toBe(
      'https://github.com/octocat/private.git',
    );
    expect(exists(renderer, 'project-error')).toBe(false);

    await press(renderer, 'project-clone');
    expect(onCloneRepo).toHaveBeenCalledWith('https://github.com/octocat/private.git', 'private');

    // SSH URL shows non-blocking warning notice.
    await press(renderer, 'project-new');
    await press(renderer, 'project-new-mode-clone');
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findByProps({testID: 'project-repo-url'})
        .props.onChangeText('git@github.com:octocat/hello.git');
    });
    expect(exists(renderer, 'project-ssh-notice')).toBe(true);

    // Connect button from token error switches to GitHub source.
    await ReactTestRenderer.act(async () => {
      renderer.root
        .findByProps({testID: 'project-repo-url'})
        .props.onChangeText('https://ghp_x@github.com/a/b.git');
    });
    await press(renderer, 'project-error-connect');
    expect(exists(renderer, 'project-new-sheet')).toBe(false);
    expect(isSelected(renderer, 'project-tab-github')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('renders 3-step GitHub sign-in explainer when disconnected and Sign in again when expired', async () => {
    const onLogin = jest.fn();
    const onConfirmConnected = jest.fn();
    const disconnected = await renderHub({onConfirmConnected, onLogin});
    await press(disconnected, 'project-tab-github');

    expect(disconnected.root.findByProps({testID: 'project-github-status'}).props.children).toBe(
      'GitHub isn’t connected',
    );
    expect(exists(disconnected, 'project-github-signin')).toBe(true);
    await press(disconnected, 'project-hub-login');
    await press(disconnected, 'project-hub-confirm-login');
    expect(onLogin).toHaveBeenCalledTimes(1);
    expect(onConfirmConnected).toHaveBeenCalledTimes(1);
    await ReactTestRenderer.act(async () => {
      disconnected.unmount();
    });

    // Connected but saved sign-in expired -> Sign in again calls onLogin (fixes U5 dead end).
    const expired = await renderHub({
      connected: true,
      githubError: {
        message: 'GitHub could not list repositories. Sign in again.',
        authBroken: true,
      },
      githubUsername: '0x1379',
      onLogin,
    });
    await press(expired, 'project-tab-github');
    expect(exists(expired, 'project-github-error')).toBe(true);
    await press(expired, 'project-hub-login');
    expect(onLogin).toHaveBeenCalledTimes(2);
    await ReactTestRenderer.act(async () => {
      expired.unmount();
    });
  });

  test('scopes clone failures to their source with Show output and Try again', async () => {
    const onShowCloneOutput = jest.fn();
    const onRetryClone = jest.fn();
    const cloneError = {
      name: 'hello-world',
      source: 'octocat/hello-world',
      kind: 'github' as const,
      windowId: 'win-term-9',
      message: 'Nothing was opened. The terminal shows git’s error.',
    };
    const renderer = await renderHub({
      cloneError,
      connected: true,
      githubRepositoriesLoaded: true,
      onRetryClone,
      onShowCloneOutput,
      projects: [
        {name: 'notes', path: '/workspace/projects/notes'},
        {
          name: 'hello-world',
          path: 'octocat/hello-world',
          remote: 'https://github.com/octocat/hello-world.git',
        },
      ],
    });

    // Not shown on the local source when the failed clone was from GitHub.
    expect(exists(renderer, 'project-clone-error')).toBe(false);

    // Shown on GitHub source with both recovery actions.
    await press(renderer, 'project-tab-github');
    expect(exists(renderer, 'project-clone-error')).toBe(true);
    await press(renderer, 'project-clone-show-output');
    expect(onShowCloneOutput).toHaveBeenCalledWith('win-term-9');
    await press(renderer, 'project-clone-retry');
    expect(onRetryClone).toHaveBeenCalledWith(cloneError);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('distinguishes unloaded vs empty GitHub repository lists', async () => {
    const unloaded = await renderHub({connected: true, githubRepositoriesLoaded: false});
    await press(unloaded, 'project-tab-github');
    expect(exists(unloaded, 'project-github-empty')).toBe(false);
    expect(exists(unloaded, 'project-github-unloaded')).toBe(true);
    await ReactTestRenderer.act(async () => {
      unloaded.unmount();
    });

    const empty = await renderHub({
      connected: true,
      githubRepositoriesLoaded: true,
      githubUsername: 'octocat',
    });
    await press(empty, 'project-tab-github');
    expect(empty.root.findByProps({testID: 'project-github-empty-title'}).props.children).toBe(
      'No repositories found',
    );
    expect(empty.root.findByProps({testID: 'project-github-empty-body'}).props.children).toContain(
      '@octocat',
    );
    await ReactTestRenderer.act(async () => {
      empty.unmount();
    });
  });
  test('virtualizes a long GitHub list and filters across all of it', async () => {
    const projects = Array.from({length: 300}, (_, index) => {
      const name = `repo-${String(index).padStart(3, '0')}`;
      return {name, path: `octocat/${name}`, remote: `https://github.com/octocat/${name}.git`};
    });
    const renderer = await renderHub({
      connected: true,
      githubRepositoriesLoaded: true,
      githubUsername: 'octocat',
      projects,
    });
    await press(renderer, 'project-tab-github');
    expect(renderer.root.findByProps({testID: 'project-github-status'}).props.children).toBe('@octocat · 300 repos');

    const renderedRows = () => new Set(
      renderer.root
        .findAll(node => typeof node.props.testID === 'string' && /^project-repo-\d{3}$/.test(node.props.testID))
        .map(node => node.props.testID as string),
    );
    // Only a window of rows is mounted, not all 300.
    expect(renderedRows().has('project-repo-000')).toBe(true);
    expect(renderedRows().size).toBeLessThan(100);

    // Fixed-height rows: the list can place row 120 without measuring it.
    const list = renderer.root.findAll(
      node => node.props.testID === 'project-github-list' && typeof node.props.getItemLayout === 'function',
    )[0];
    const rowHeight = projectRowHeight(PixelRatio.getFontScale());
    expect(list.props.getItemLayout(null, 120)).toEqual({length: rowHeight, offset: 4 + rowHeight * 120, index: 120});

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-filter-input'}).props.onChangeText('REPO-287');
    });
    expect(renderedRows()).toEqual(new Set(['project-repo-287']));
    await press(renderer, 'project-repo-287');
    expect(isSelected(renderer, 'project-repo-287')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'project-filter-input'}).props.onChangeText('nothing-like-this');
    });
    expect(exists(renderer, 'project-filter-empty')).toBe(true);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('lists repositories that arrive while the rest are still loading', async () => {
    const renderer = await renderHub({
      connected: true,
      githubRepositoriesLoaded: false,
      githubUsername: 'octocat',
      loadingRepos: true,
      projects: ['one', 'two', 'three'].map(name => ({
        name,
        path: `octocat/${name}`,
        remote: `https://github.com/octocat/${name}.git`,
      })),
    });
    await press(renderer, 'project-tab-github');
    expect(renderer.root.findByProps({testID: 'project-github-status'}).props.children).toBe('@octocat · 3 repos');
    expect(exists(renderer, 'project-github-loading')).toBe(false);
    expect(exists(renderer, 'project-two')).toBe(true);
    const refresh = renderer.root.findAll(
      node => node.props.testID === 'project-github-refresh' && node.props.accessibilityState !== undefined,
    )[0];
    expect(refresh.props.accessibilityState.busy).toBe(true);
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('preselects the last-used folder when switching to This phone from GitHub', async () => {
    // Round-1 bug 10a: Claude's picker opened on GitHub (folders not listed
    // yet) and This phone then showed no selection.
    let state: ProjectPickerState = {
      ...INITIAL_PROJECT_PICKER_STATE,
      source: 'github',
      sourceAutoGithub: true,
      selectedKey: 'github:octocat/hello-world',
    };
    const projects = [
      {name: 'repo-a', path: '/workspace/projects/repo-a', modifiedMs: 900},
      {name: 'repo-b', path: '/workspace/projects/repo-b', modifiedMs: 100},
      {name: 'hello-world', path: 'octocat/hello-world', remote: 'https://github.com/octocat/hello-world.git'},
    ];
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    const render = () => (
      <ProjectHubScreen
        connected
        githubRepositoriesLoaded
        lastOpenedAtByName={{'repo-b': 200}}
        loadingRepos={false}
        onBack={noop}
        onCloneRepo={noop}
        onConfirmConnected={noop}
        onCreateProject={noop}
        onLogin={noop}
        onOpenProject={noop}
        onPickerStateChange={updater => {
          state = typeof updater === 'function' ? updater(state) : updater;
          renderer.update(render());
        }}
        onRefreshRepos={noop}
        pickerState={state}
        projects={projects}
        toolName="Claude Code"
      />
    );
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(render());
    });
    await press(renderer, 'project-tab-local');
    expect(state.source).toBe('local');
    expect(state.sourceAutoGithub).toBe(false);
    expect(state.selectedKey).toBe('local:repo-b');
    expect(exists(renderer, 'project-repo-b-selected')).toBe(true);

    // Going back to GitHub keeps the folder; a valid local selection is kept too.
    await press(renderer, 'project-tab-github');
    await press(renderer, 'project-tab-local');
    expect(state.selectedKey).toBe('local:repo-b');
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('switches an automatic GitHub tab back to local folders once they load', () => {
    const keys = new Set(['local:repo-a', 'local:repo-b']);
    const autoGithub: ProjectPickerState = {
      ...INITIAL_PROJECT_PICKER_STATE,
      source: 'github',
      sourceAutoGithub: true,
      selectedKey: 'github:octocat/hello-world',
    };
    expect(pickerStateAfterLocalRefresh(autoGithub, keys, 'local:repo-b')).toMatchObject({
      source: 'local',
      sourceAutoGithub: false,
      selectedKey: 'local:repo-b',
    });
    // The user chose GitHub (or a requested repo did): leave it alone.
    const chosenGithub = {...autoGithub, sourceAutoGithub: false};
    expect(pickerStateAfterLocalRefresh(chosenGithub, keys, 'local:repo-b')).toBe(chosenGithub);
    // Local tab: keep a valid selection, otherwise preselect the preferred folder.
    const localValid = {...INITIAL_PROJECT_PICKER_STATE, selectedKey: 'local:repo-a'};
    expect(pickerStateAfterLocalRefresh(localValid, keys, 'local:repo-b')).toBe(localValid);
    expect(pickerStateAfterLocalRefresh({...INITIAL_PROJECT_PICKER_STATE, selectedKey: 'local:gone'}, keys, 'local:repo-b').selectedKey).toBe('local:repo-b');
    expect(pickerStateAfterLocalRefresh(INITIAL_PROJECT_PICKER_STATE, keys, 'local:repo-b').selectedKey).toBe('local:repo-b');
  });

  test('sizes rows for the system font scale and filters on name or owner', () => {
    expect(projectRowHeight(1)).toBe(54);
    expect(projectRowHeight(1.3)).toBe(64);
    expect(projectRowHeight(0)).toBe(54);
    expect(projectRowHeight(Number.NaN)).toBe(54);
    const projects = [
      {name: 'alpha', path: 'octocat/alpha', remote: 'https://github.com/octocat/alpha.git'},
      {name: 'beta', path: 'acme/beta', remote: 'https://github.com/acme/beta.git'},
    ];
    const keys = projects.map(project => `${project.name}\n${project.path}`.toLowerCase());
    expect(filterProjects(projects, keys, '')).toBe(projects);
    expect(filterProjects(projects, keys, 'acme')).toEqual([projects[1]]);
    expect(filterProjects(projects, keys, 'alp')).toEqual([projects[0]]);
  });
});
