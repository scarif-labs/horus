/** Only fixed diagnostic summaries leave the installer; arbitrary output is omitted. */
export const MAX_DIAGNOSTIC_LOG_CHARS = 4096;
export const EMPTY_DIAGNOSTICS = 'No diagnostic output was captured.';
export const OMITTED_DIAGNOSTICS = 'Installer output was omitted because it contained no recognized safe diagnostic message.';
export const BACKGROUND_START_BLOCKED = 'Android blocked starting the installer in the background.';
export const PROVISIONING_STAGES = ['start', 'apk', 'apk_failed', 'base_ready', 'github', 'github_failed', 'claude', 'claude_failed', 'codex', 'codex_failed', 'opencode', 'opencode_failed', 'normalize', 'normalize_failed', 'verify', 'verify_failed', 'ready'] as const;
export const PROVISIONING_OUTCOMES = ['failed', 'timed_out', 'cancelled', 'spawn_failed', 'not_started', 'incomplete'] as const;
export const PROVISIONING_SIGNALS = ['sighup', 'sigint', 'sigquit', 'sigill', 'sigabrt', 'sigbus', 'sigkill', 'sigusr1', 'sigsegv', 'sigusr2', 'sigpipe', 'sigterm', 'sigxcpu', 'sigxfsz', 'sigsys'] as const;
export type ProvisioningDiagnostics = Readonly<{
  outcome: typeof PROVISIONING_OUTCOMES[number];
  stage?: string;
  exitCode?: number;
  signal?: string;
  commandExitCode?: number;
  log: string;
}>;
const RULES: ReadonlyArray<readonly [string, string]> = [
  [
    "no space left on device|ENOSPC",
    "No space left on device."
  ],
  [
    "out of memory|cannot allocate memory|ENOMEM|JavaScript heap out of memory",
    "The installer ran out of memory."
  ],
  [
    "could not get lock|unable to (acquire.*lock|lock database)|failed to open apk database",
    "Another package installation holds the package database lock."
  ],
  [
    "dpkg was interrupted",
    "Debian package configuration was interrupted."
  ],
  [
    "permission denied|EACCES",
    "Permission denied while installing packages."
  ],
  [
    "failed to (extract|commit)|operation not permitted|too many links|function not implemented|read-only file system|cross-device link|I/O error|failure writing output|curl: \\(23\\)|EPERM|EMLINK|EXDEV|EROFS",
    "Writing package files to the phone's storage failed."
  ],
  [
    "could not resolve|temporary failure resolving|temporary failure (in name )?resolution|ENOTFOUND|EAI_AGAIN|EAI_NONAME|DNS:",
    "Could not resolve a download host."
  ],
  [
    "curl: \\(77\\)|error adding trust anchors|error setting certificate",
    "The security certificates needed for downloads are missing or unreadable."
  ],
  [
    "TLS:|SSL certificate|certificate verify failed|certificate not trusted|certificate has expired|not yet valid|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|ERR_TLS_|curl: \\(35\\)",
    "The secure download connection failed (TLS)."
  ],
  [
    "timed out|ETIMEDOUT|\\bEIDLETIMEOUT\\b|Idle timeout reached for host|curl: \\(28\\)",
    "A download connection timed out."
  ],
  [
    "ENETUNREACH|ECONN|EHOSTUNREACH|failed to fetch|unable to fetch|fetch failed|network is unreachable|network unreachable|host is unreachable|connection refused|connection reset|socket hang up|network socket disconnected|curl: \\((7|52|56)\\)",
    "Network is unreachable while downloading packages."
  ],
  [
    "EBADENGINE|unsupported engine",
    "EBADENGINE: incompatible Node.js version."
  ],
  [
    "EBADPLATFORM|unsupported platform|missing optional dependency",
    "A required platform package is unavailable."
  ],
  [
    "web page instead of.*installer",
    "The download returned a web page instead of an installer."
  ],
  [
    "curl: \\(22\\)|HTTP[^\\n]*(401|403|404|407|429|500|502|503|504)",
    "The download server returned an HTTP error."
  ],
  [
    "BAD signature|UNTRUSTED signature|integrity error|integrity check failed|EINTEGRITY|BAD archive|BAD checksum|failed its checksum|hash sum mismatch|checksum mismatch|format is invalid|unexpected end of file",
    "A downloaded package was damaged or failed its signature check."
  ],
  [
    "\\bETARGET\\b|no matching version found",
    "The requested package version is missing from the package index."
  ],
  [
    "unable to select packages|unable to locate package|has no installation candidate|could not find a repo|no such package|index not found|E404",
    "A required package is missing from the package list."
  ],
  [
    "unmet dependencies|broken packages|unsatisfiable constraints|conflicts with",
    "Package dependencies could not be resolved."
  ],
  [
    "command not found|no such file or directory",
    "A required installation command or file was not found."
  ],
  [
    "^(E:|ERROR:|npm (error|ERR!)|dpkg: error|apk: error)",
    "The package manager reported an installation error."
  ]
];
const rules = RULES.map(([pattern, summary]) => [new RegExp(pattern, 'i'), summary] as const);
const safe = new Set([...RULES.map(([, summary]) => summary), EMPTY_DIAGNOSTICS, OMITTED_DIAGNOSTICS, BACKGROUND_START_BLOCKED]);

// Only these known npm codes and small numbers are exported, never other text.
const NPM_CODES = 'ETARGET|E[45][0-9]{2}|EACCES|EAI_AGAIN|EAI_FAIL|EBADENGINE|EBADPLATFORM|EBUSY|ECONNABORTED|ECONNREFUSED|ECONNRESET|EEXIST|EHOSTUNREACH|EIDLETIMEOUT|EINTEGRITY|EINVAL|EIO|EJSONPARSE|ELOOP|EMFILE|EMLINK|ENETUNREACH|ENOENT|ENOMEM|ENOSPC|ENOTCACHED|ENOTDIR|ENOTEMPTY|ENOTFOUND|ENOVERSIONS|EPERM|EPIPE|EPROTO|ERESOLVE|EROFS|ERR_SOCKET_TIMEOUT|ETIMEDOUT|EUSAGE|EXDEV|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|UNABLE_TO_VERIFY_LEAF_SIGNATURE|[0-9]{1,3}';
const CODE_PREFIX = 'Installer error code: ';
const CODE_RULES = ([
  ['npm', `^npm (?:error|ERR!) code (${NPM_CODES})$`],
  ['curl', '^curl: \\(([0-9]{1,2})\\)'],
  ['dpkg', 'returned error exit status ([0-9]{1,3})$'],
  ['apk', 'script exited with error ([0-9]{1,3})$'],
] as const).map(([tool, pattern]) => [tool, new RegExp(pattern)] as const);
const SAFE_CODE = new RegExp(`^${CODE_PREFIX}(?:npm (?:${NPM_CODES})|curl [0-9]{1,2}|(?:dpkg|apk) [0-9]{1,3})$`);

/** The fixed lines that stand in for one line of installer output. */
function projectLine(text: string): string[] {
  if (safe.has(text) || SAFE_CODE.test(text)) return [text];
  const summary = rules.find(([pattern]) => pattern.test(text))?.[1];
  const projected = summary === undefined ? [] : [summary];
  for (const [tool, pattern] of CODE_RULES) {
    const code = text.match(pattern)?.[1];
    if (code !== undefined) return [...projected, `${CODE_PREFIX}${tool} ${code}`];
  }
  return projected;
}

/** Limits work, drops oversized lines whole and exports no raw values, even unknown secret formats. */
export function sanitizeProvisionLog(raw: string | undefined): string {
  const tail = raw?.slice(-32768);
  if (!tail?.trim()) return EMPTY_DIAGNOSTICS;
  const summaries = new Set<string>();
  for (const line of tail.split(/\r\n?|\n/)) {
    if (line.length > 2048) continue;
    const text = line.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').trim();
    for (const safeLine of projectLine(text)) summaries.add(safeLine);
  }
  return Array.from(summaries).join('\n').slice(0, MAX_DIAGNOSTIC_LOG_CHARS) || OMITTED_DIAGNOSTICS;
}

export function safeProvisionStage(stage: unknown): string | undefined {
  return typeof stage === 'string' && (PROVISIONING_STAGES as readonly string[]).includes(stage) ? stage : undefined;
}
export function safeExitCode(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 255 ? value : undefined;
}
export function safeExitSignal(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.toLowerCase();
  return (PROVISIONING_SIGNALS as readonly string[]).includes(normalized) ? normalized : undefined;
}

/** Validate optional wire fields before the UI can retain them; old native replies remain supported. */
export function readProvisionDiagnostics(value: Readonly<{outcome?: unknown; stage?: unknown; exitCode?: unknown; signal?: unknown; commandExitCode?: unknown; log?: unknown}>): ProvisioningDiagnostics | undefined {
  if (value.outcome === undefined && value.stage === undefined && value.exitCode === undefined && value.signal === undefined && value.commandExitCode === undefined && value.log === undefined) return undefined;
  if (typeof value.outcome !== 'string' || !(PROVISIONING_OUTCOMES as readonly string[]).includes(value.outcome) ||
      (value.log !== undefined && (typeof value.log !== 'string' || value.log.length > MAX_DIAGNOSTIC_LOG_CHARS)) ||
      (value.stage !== undefined && safeProvisionStage(value.stage) === undefined) ||
      (value.exitCode !== undefined && safeExitCode(value.exitCode) === undefined) ||
      (value.signal !== undefined && safeExitSignal(value.signal) === undefined) ||
      (value.commandExitCode !== undefined && safeExitCode(value.commandExitCode) === undefined)) return undefined;
  return {
    outcome: value.outcome as ProvisioningDiagnostics['outcome'],
    ...(value.stage === undefined ? {} : {stage: safeProvisionStage(value.stage)}),
    ...(value.exitCode === undefined ? {} : {exitCode: safeExitCode(value.exitCode)}),
    ...(value.signal === undefined ? {} : {signal: safeExitSignal(value.signal)}),
    ...(value.commandExitCode === undefined ? {} : {commandExitCode: safeExitCode(value.commandExitCode)}),
    log: sanitizeProvisionLog(value.log as string | undefined),
  };
}
