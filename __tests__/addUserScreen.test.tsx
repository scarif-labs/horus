import React from 'react';
import {BackHandler} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {ProfileUser} from '../src/profile/profileStore';
import {AddUserScreen, addUserInstallDetail, addUserInstallProgress, type AddUserActions} from '../src/ui/AddUserScreen';

const ALPINE_USER: ProfileUser = {distro: 'alpine', username: 'horus', avatar: 'moth'};

function fakeActions(overrides: Partial<AddUserActions> = {}) {
  return {
    installBeside: jest.fn(async () => ({kind: 'success'} as const)),
    createUser: jest.fn(async () => ({kind: 'success'} as const)),
    ...overrides,
  } as const;
}

async function render(actions: AddUserActions, users: readonly ProfileUser[] = [ALPINE_USER]) {
  const created: ProfileUser[] = [];
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <AddUserScreen actions={actions} existingUsers={users} onBack={() => undefined} onCreated={user => { created.push(user); }} />,
    );
  });
  const press = async (testID: string) => {
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID}).props.onPress();
      for (let index = 0; index < 4; index += 1) await Promise.resolve();
    });
  };
  const type = async (testID: string, text: string) => {
    await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID}).props.onChangeText(text); });
  };
  const has = (testID: string) => renderer.root.findAllByProps({testID}).length > 0;
  const fill = async () => {
    await press('account-avatar-quill');
    await type('account-username', 'deb');
    await press('account-next');
    await type('account-password', 'debian pass');
    await type('account-password-confirm', 'debian pass');
  };
  return {renderer, created, press, has, fill};
}

describe('AddUserScreen', () => {
  test('formats only this request’s actual progress and handles missing sizes', () => {
    expect(addUserInstallDetail({status: 'working', requestId: 'horus-add-user-1', stage: 'download', downloadedBytes: 42, totalBytes: 100})).toBe('Downloading Linux… 42%');
    expect(addUserInstallDetail({status: 'working', requestId: 'horus-add-user-1', stage: 'download'})).toBe('Downloading Linux…');
    expect(addUserInstallDetail({status: 'working', requestId: 'other', stage: 'download', downloadedBytes: 42, totalBytes: 100})).toBeUndefined();
    expect(addUserInstallDetail({status: 'working', requestId: 'horus-add-user-1', stage: 'extract'})).toBe('Unpacking Linux…');
    // One bar for the whole install: the download fills most of it, later stages move it on.
    const halfway = addUserInstallProgress({status: 'working', requestId: 'horus-add-user-1', stage: 'download', downloadedBytes: 50, totalBytes: 100});
    expect(halfway?.percent).toBe(50);
    expect(halfway?.fraction).toBeCloseTo(0.365);
    expect(addUserInstallProgress({status: 'working', requestId: 'horus-add-user-1', stage: 'extract'})?.fraction).toBeGreaterThan(halfway?.fraction ?? 1);
  });
  test('shows live installation detail while a download is running', async () => {
    let finish!: (value: {kind: 'success'}) => void;
    const installBeside = jest.fn(() => new Promise<{kind: 'success'}>(resolve => { finish = resolve; }));
    const actions = {...fakeActions({installBeside}), readInstallProgress: jest.fn(async () => ({label: 'Downloading Linux…', fraction: 0.3, percent: 42}))};
    const {renderer, press, fill} = await render(actions);
    await fill();
    await press('add-user-create');
    expect(renderer.root.findByProps({testID: 'add-user-progress-label'}).props.children).toBe('Downloading Linux…');
    expect(renderer.root.findByProps({testID: 'add-user-progress-percent'}).props.children).toBe('42%');
    expect(renderer.root.findByProps({testID: 'add-user-progress'}).props.accessibilityValue.now).toBe(30);
    expect(renderer.root.findByProps({testID: 'add-user-username'}).props.children).toBe('deb');
    await ReactTestRenderer.act(async () => { finish({kind: 'success'}); await Promise.resolve(); });
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });
  test('rejects an existing username before installing', async () => {
    const actions = fakeActions();
    const {renderer, press, has} = await render(actions);
    await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID: 'account-username'}).props.onChangeText('horus'); });
    expect(renderer.root.findByProps({testID: 'account-error'}).props.children).toBe('That username is already in use.');
    await press('account-next');
    expect(has('add-user-create')).toBe(false);
    expect(actions.installBeside).not.toHaveBeenCalled();
    expect(renderer.root.findAllByProps({children: 'That username is already in use.'}).length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });
  test('shows the username limit and updates the count as the name changes', async () => {
    const {renderer} = await render(fakeActions());
    const input = () => renderer.root.findByProps({testID: 'account-username'});
    const count = () => renderer.root.findByProps({testID: 'account-username-count'});
    expect(input().props.maxLength).toBe(32);
    expect(count().props.children).toBe('0/32');
    for (const username of ['a'.repeat(32), 'Vi Shesh', '']) {
      await ReactTestRenderer.act(async () => { input().props.onChangeText(username); });
      const length = input().props.value.length;
      expect(count().props.children).toBe(`${length}/32`);
      expect(count().props.accessibilityLabel).toBe(`${length} of 32 characters used`);
    }
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('installs Debian beside Alpine, then creates the Debian user', async () => {
    const actions = fakeActions();
    const {renderer, created, press, fill} = await render(actions);
    await fill();
    await press('add-user-create');

    expect(actions.installBeside).toHaveBeenCalledWith('debian');
    expect(actions.createUser).toHaveBeenCalledWith({distro: 'debian', username: 'deb', avatar: 'quill', password: 'debian pass'});
    expect(created).toEqual([{distro: 'debian', username: 'deb', avatar: 'quill'}]);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('offers Alpine when Debian was set up first', async () => {
    const actions = fakeActions();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <AddUserScreen actions={actions} existingUsers={[{distro: 'debian', username: 'deb', avatar: 'quill'}]} onBack={() => undefined} onCreated={() => undefined} />,
      );
    });
    expect(renderer.root.findAllByProps({children: 'New Alpine user'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'account-home-hint'}).props.children).toBe('/home/… · Alpine');
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('shows the install and account-creation phases separately', async () => {
    let finishInstall!: (result: {kind: 'success'}) => void;
    let finishCreate!: (result: {kind: 'success'}) => void;
    const actions = fakeActions({
      installBeside: jest.fn(() => new Promise(resolve => { finishInstall = resolve; })),
      createUser: jest.fn(() => new Promise(resolve => { finishCreate = resolve; })),
    });
    const {renderer, press, fill, has} = await render(actions);
    await fill();
    await press('add-user-create');

    expect(has('add-user-task-install-working')).toBe(true);
    expect(has('add-user-task-create-waiting')).toBe(true);
    expect(renderer.root.findByProps({testID: 'add-user-progress-label'}).props.children).toBe('Preparing the Linux files…');

    await ReactTestRenderer.act(async () => {
      finishInstall({kind: 'success'});
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(has('add-user-task-install-done')).toBe(true);
    expect(has('add-user-task-create-working')).toBe(true);
    expect(renderer.root.findByProps({testID: 'add-user-progress-label'}).props.children).toBe('Saving deb…');

    await ReactTestRenderer.act(async () => {
      finishCreate({kind: 'success'});
      await Promise.resolve();
    });
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('never creates the user when the install fails, and can retry', async () => {
    const actions = fakeActions({
      installBeside: jest.fn()
        .mockResolvedValueOnce({kind: 'error', errorCode: 'download_failed'})
        .mockResolvedValueOnce({kind: 'success'}),
    });
    const {renderer, created, press, has, fill} = await render(actions);
    await fill();
    await press('add-user-create');

    expect(has('add-user-failed')).toBe(true);
    expect(has('add-user-task-install-failed')).toBe(true);
    expect(renderer.root.findByProps({testID: 'add-user-failure-message'}).props.children).toContain('Check your connection');
    expect(renderer.root.findByProps({testID: 'add-user-error-code'}).props.children).toContain('download_failed');
    expect(actions.createUser).not.toHaveBeenCalled();
    await press('add-user-retry');
    expect(created).toHaveLength(1);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('explains account creation failures and keeps the installed distribution when editing', async () => {
    const actions = fakeActions({
      createUser: jest.fn()
        .mockResolvedValueOnce({kind: 'error', code: 'duplicate_username'})
        .mockResolvedValueOnce({kind: 'success'}),
    });
    const {renderer, created, press, fill, has} = await render(actions);
    await fill();
    await press('add-user-create');

    expect(has('add-user-task-install-done')).toBe(true);
    expect(has('add-user-task-create-failed')).toBe(true);
    expect(renderer.root.findByProps({testID: 'add-user-failure-message'}).props.children).toContain('already in use');
    expect(actions.installBeside).toHaveBeenCalledTimes(1);

    // A refused name goes back to the name half; the seal and password are kept.
    await press('add-user-edit');
    expect(has('account-avatar-quill-selected')).toBe(true);
    await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID: 'account-username'}).props.onChangeText('debe'); });
    await press('account-next');
    await press('add-user-create');
    expect(actions.installBeside).toHaveBeenCalledTimes(1);
    expect(actions.createUser).toHaveBeenCalledTimes(2);
    expect(created).toEqual([{distro: 'debian', username: 'debe', avatar: 'quill'}]);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });

  test('uses the two-beat form: Back steps from the password to the name, then closes', async () => {
    const subscriptions: Array<{handler: Parameters<typeof BackHandler.addEventListener>[1]; removed: boolean}> = [];
    const addListener = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      const entry = {handler, removed: false};
      subscriptions.push(entry);
      return {remove: () => { entry.removed = true; }};
    });
    const hardwareBack = async () => {
      await ReactTestRenderer.act(async () => { subscriptions.filter(entry => !entry.removed).at(-1)?.handler({} as never); });
    };
    const onBack = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <AddUserScreen actions={fakeActions()} existingUsers={[ALPINE_USER]} onBack={onBack} onCreated={() => undefined} />,
      );
    });
    const has = (testID: string) => renderer.root.findAllByProps({testID}).length > 0;
    try {
      expect(has('add-user-detail')).toBe(false);
      expect(renderer.root.findAllByProps({children: 'New Debian user'}).length).toBeGreaterThan(0);
      expect(renderer.root.findByProps({testID: 'account-home-hint'}).props.children).toBe('/home/… · Debian');
      await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID: 'account-username'}).props.onChangeText('deb'); });
      await ReactTestRenderer.act(async () => { renderer.root.findByProps({testID: 'account-next'}).props.onPress(); });
      expect(has('add-user-create')).toBe(true);
      expect(renderer.root.findAllByProps({children: 'Add Debian user  →'}).length).toBeGreaterThan(0);
      await hardwareBack();
      expect(has('account-username')).toBe(true);
      expect(onBack).not.toHaveBeenCalled();
      await hardwareBack();
      expect(onBack).toHaveBeenCalledTimes(1);
    } finally {
      addListener.mockRestore();
      await ReactTestRenderer.act(async () => { renderer.unmount(); });
    }
  });

  test('offers nothing once every distribution has its user', async () => {
    const {renderer, has} = await render(fakeActions(), [ALPINE_USER, {distro: 'debian', username: 'deb', avatar: 'quill'}]);
    expect(has('add-user-none')).toBe(true);
    expect(has('add-user-create')).toBe(false);
    await ReactTestRenderer.act(async () => { renderer.unmount(); });
  });
});
