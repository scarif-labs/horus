import {
  MAX_TERMINAL_TITLE_LENGTH,
  createTerminalTitleThrottle,
  normalizeTerminalTitle,
  terminalWindowSubtitle,
} from '../src/terminal/terminalTitle';

describe('normalizeTerminalTitle', () => {
  it('strips control characters and collapses whitespace', () => {
    expect(normalizeTerminalTitle('  vim\tnotes.md\u0007\n ')).toBe('vim notes.md');
  });

  it('keeps emoji and cuts long titles on a code point boundary', () => {
    const long = '✳'.repeat(MAX_TERMINAL_TITLE_LENGTH + 10);
    const out = normalizeTerminalTitle(long);
    expect(Array.from(out)).toHaveLength(MAX_TERMINAL_TITLE_LENGTH);
    expect(out.endsWith('…')).toBe(true);
    expect(normalizeTerminalTitle('build 👍🏽')).toBe('build 👍🏽');
  });
});

describe('terminalWindowSubtitle', () => {
  it('prefers a program-set title over the cwd', () => {
    expect(terminalWindowSubtitle('/workspace/projects', 'my-title')).toBe('my-title');
  });

  it('falls back to the cwd when no title is set or it is blank', () => {
    expect(terminalWindowSubtitle('/workspace/projects', undefined)).toBe('/workspace/projects');
    expect(terminalWindowSubtitle('/workspace/projects', '')).toBe('/workspace/projects');
    expect(terminalWindowSubtitle('/workspace/projects', ' \u0007 ')).toBe('/workspace/projects');
    expect(terminalWindowSubtitle(undefined, undefined)).toBeUndefined();
  });

  it('keeps the cwd when the program title only repeats the window name', () => {
    expect(terminalWindowSubtitle('/workspace/projects/s1', 'OpenCode', 'OpenCode')).toBe('/workspace/projects/s1');
    expect(terminalWindowSubtitle('/workspace/projects/s1', '✳ Claude Code', 'Claude Code')).toBe('/workspace/projects/s1');
    expect(terminalWindowSubtitle('/workspace/projects/s1', 'OpenCode - fix tests', 'OpenCode')).toBe('OpenCode - fix tests');
    expect(terminalWindowSubtitle(undefined, 'OpenCode', 'OpenCode')).toBe('OpenCode');
  });
});

describe('createTerminalTitleThrottle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('delivers the first title at once and drops repeats', () => {
    const deliver = jest.fn();
    const throttle = createTerminalTitleThrottle(deliver, 1_000);
    throttle.push('my-title');
    throttle.push('my-title');
    jest.advanceTimersByTime(5_000);
    throttle.push('my-title');
    expect(deliver.mock.calls).toEqual([['my-title']]);
  });

  it('coalesces fast spinner titles into one trailing update per interval', () => {
    const deliver = jest.fn();
    const throttle = createTerminalTitleThrottle(deliver, 1_000);
    throttle.push('⠋ task');
    throttle.push('⠙ task');
    throttle.push('⠹ task');
    expect(deliver.mock.calls).toEqual([['⠋ task']]);
    jest.advanceTimersByTime(999);
    expect(deliver).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(deliver.mock.calls).toEqual([['⠋ task'], ['⠹ task']]);
  });

  it('does not deliver after cancel', () => {
    const deliver = jest.fn();
    const throttle = createTerminalTitleThrottle(deliver, 1_000);
    throttle.push('a');
    throttle.push('b');
    throttle.cancel();
    jest.advanceTimersByTime(2_000);
    expect(deliver.mock.calls).toEqual([['a']]);
  });

  it('delivers a cleared title so the cwd comes back', () => {
    const deliver = jest.fn();
    const throttle = createTerminalTitleThrottle(deliver, 1_000);
    throttle.push('my-title');
    jest.advanceTimersByTime(1_000);
    throttle.push('');
    expect(deliver.mock.calls).toEqual([['my-title'], ['']]);
  });
});
