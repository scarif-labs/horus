/** Longest program-set title shown in a window titlebar. */
export const MAX_TERMINAL_TITLE_LENGTH = 120;

/** How often a program-set title may reach the titlebar; spinner titles update far faster. */
export const TERMINAL_TITLE_THROTTLE_MS = 1_000;

/**
 * Cleans an OSC 0/2 window title for the titlebar: control characters go,
 * whitespace runs collapse to one space, and long titles are cut.
 */
export function normalizeTerminalTitle(raw: string): string {
  const flat = raw.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (flat.length <= MAX_TERMINAL_TITLE_LENGTH) return flat;
  return `${Array.from(flat).slice(0, MAX_TERMINAL_TITLE_LENGTH - 1).join('').trimEnd()}…`;
}

/** Letters and digits only, lowercased, so "✳ Claude Code" matches "Claude Code". */
function titleKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * A title the running program set wins; otherwise the window keeps its own
 * subtitle (usually the cwd). A program title that only repeats the window's
 * name (OpenCode sets "OpenCode") says nothing new, so the subtitle stays.
 */
export function terminalWindowSubtitle(
  fallback: string | undefined,
  terminalTitle: string | undefined,
  windowTitle?: string,
): string | undefined {
  const title = terminalTitle === undefined ? '' : normalizeTerminalTitle(terminalTitle);
  if (title.length === 0) return fallback;
  if (fallback !== undefined && windowTitle !== undefined && titleKey(title) === titleKey(windowTitle)) return fallback;
  return title;
}

export type TerminalTitleThrottle = Readonly<{
  push: (title: string) => void;
  cancel: () => void;
}>;

/**
 * Passes the first title change straight through, then at most one per
 * [intervalMs], always ending on the latest title. Repeats are dropped.
 */
export function createTerminalTitleThrottle(
  deliver: (title: string) => void,
  intervalMs: number = TERMINAL_TITLE_THROTTLE_MS,
): TerminalTitleThrottle {
  let delivered: string | undefined;
  let pending: string | undefined;
  let lastDeliveredAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timer = undefined;
    if (pending === undefined) return;
    const next = pending;
    pending = undefined;
    lastDeliveredAt = Date.now();
    if (next === delivered) return;
    delivered = next;
    deliver(next);
  };

  return {
    push(raw: string) {
      const title = normalizeTerminalTitle(raw);
      if (timer === undefined && title === delivered) return;
      pending = title;
      if (timer !== undefined) return;
      const wait = lastDeliveredAt + intervalMs - Date.now();
      if (wait <= 0) {
        flush();
      } else {
        timer = setTimeout(flush, wait);
      }
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pending = undefined;
    },
  };
}
