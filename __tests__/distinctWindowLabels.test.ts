import {distinctWindowLabels, type DesktopWindowEntry} from '../src/desktop/desktopTypes';

function win(id: string, title: string, startedAtMs: number): DesktopWindowEntry {
  return {id, kind: 'terminal', title, icon: 'shell', state: 'minimized', startedAtMs} as DesktopWindowEntry;
}

describe('distinctWindowLabels', () => {
  it('numbers same-named windows in the order they opened', () => {
    const labels = distinctWindowLabels([win('b', 'Bare terminal', 20), win('a', 'Bare terminal', 10), win('c', 'OpenCode', 5)]);
    expect(labels.get('a')).toBe('Bare terminal');
    expect(labels.get('b')).toBe('Bare terminal 2');
    expect(labels.get('c')).toBe('OpenCode');
  });
});
