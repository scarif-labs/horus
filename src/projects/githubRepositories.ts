import {buildZshScriptCommand} from '../terminal/commandFactory';
import {createRequestIdFactory} from '../terminal/requestIds';
import {
  TerminalSessionClient,
  type TerminalSessionAttachment,
} from '../terminal/session/sessionClient';
import type {TerminalSessionOperationErrorCode} from '../terminal/session/sessionContract';
import type {ProjectSummary} from './projectTypes';

/** REST page size; gh --paginate follows the Link header for the rest. */
export const GITHUB_REPO_LIST_PAGE_SIZE = 100 as const;
export const GITHUB_REPO_LIST_TIMEOUT_MS = 30_000 as const;

const GITHUB_ACCOUNT_BEGIN = 'HORUS_GITHUB_ACCOUNT_BEGIN';
const GITHUB_ACCOUNT_END = 'HORUS_GITHUB_ACCOUNT_END';
const GITHUB_REPO_LIST_BEGIN = 'HORUS_GITHUB_REPOS_BEGIN';
const GITHUB_REPO_LIST_END = 'HORUS_GITHUB_REPOS_END';
// About 40 bytes per row through the PTY: room for several thousand repositories.
const GITHUB_REPO_LIST_MAX_OUTPUT_BYTES = 256 * 1024;
// Re-parse the stream for progress at most once per this many new bytes
// (one 100-repository page is about 4 KB).
const GITHUB_REPO_LIST_PROGRESS_BYTES = 2 * 1024;
const GITHUB_USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const GITHUB_REPO_LIST_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_REPO_LIST_OWNER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$/;
const GITHUB_AVATAR_PATH_PATTERN = /^https:\/\/avatars\.githubusercontent\.com\/[A-Za-z0-9._~!$'()*+,;=:@%/-]{1,256}$/;

function isSafeGithubRepositoryName(value: string): boolean {
  return value !== '.' && value !== '..' && GITHUB_REPO_LIST_NAME_PATTERN.test(value);
}

export type GithubAccount = Readonly<{
  username: string;
  avatarUrl?: string;
}>;

export type GithubRepositoryListErrorCode =
  | TerminalSessionOperationErrorCode
  | 'command_failed'
  | 'invalid_output'
  | 'output_too_large'
  | 'protocol_error'
  | 'timeout'
  | 'teardown_failed';

export type GithubRepositoryOutputIssue =
  | 'account_marker_missing_or_incomplete'
  | 'account_record_invalid'
  | 'repositories_marker_missing_or_incomplete'
  | 'repository_row_invalid';

export type GithubRepositoryListResult =
  // truncated: the query was cut short (timeout or size cap) after rows arrived.
  | Readonly<{kind: 'success'; account: GithubAccount; repositories: readonly ProjectSummary[]; truncated?: boolean}>
  | Readonly<{kind: 'error'; account?: GithubAccount; errorCode: GithubRepositoryListErrorCode; exitCode?: number; outputIssue?: GithubRepositoryOutputIssue}>;

/** Repository rows received so far, published while later pages are still loading. */
export type GithubRepositoryListProgress = Readonly<{
  account: GithubAccount;
  repositories: readonly ProjectSummary[];
}>

/** Whether a failed repository listing points to an expired/missing GitHub login. */
export function isGithubAuthBroken(
  errorCode: GithubRepositoryListErrorCode,
  outputIssue?: GithubRepositoryOutputIssue,
): boolean {
  if (errorCode === 'command_failed') return true;
  if (
    errorCode === 'toolchain_install_failed' ||
    errorCode === 'toolchain_incomplete' ||
    errorCode === 'toolchain_github_install_failed'
  ) {
    return true;
  }
  if (errorCode === 'invalid_output' && (outputIssue === 'account_marker_missing_or_incomplete' || outputIssue === 'account_record_invalid')) {
    return true;
  }
  return false;
}

/** User-facing copy for a failed repository listing. */
export function githubRepositoryError(errorCode: GithubRepositoryListErrorCode, outputIssue?: GithubRepositoryOutputIssue): string {
  if (errorCode === 'command_failed') return 'GitHub could not list repositories. Your saved sign-in may have expired or been revoked. Sign in again.';
  if (errorCode === 'timeout') return 'GitHub took too long to respond. Check the connection and refresh.';
  if (errorCode === 'toolchain_install_failed' || errorCode === 'toolchain_incomplete' || errorCode === 'toolchain_github_install_failed') return 'GitHub CLI is not ready yet. Sign in again to retry its install.';
  if (errorCode === 'invalid_output') {
    if (outputIssue === 'account_marker_missing_or_incomplete') return 'GitHub did not return account data. Reconnect GitHub, then refresh repositories.';
    if (outputIssue === 'account_record_invalid') return 'GitHub returned account data the app could not read. Refresh and try again.';
    if (outputIssue === 'repositories_marker_missing_or_incomplete') return 'GitHub account was verified, but the repository response was incomplete. Refresh and try again.';
    if (outputIssue === 'repository_row_invalid') return 'GitHub returned a repository row the app could not read. Refresh and try again.';
    return 'GitHub returned an unexpected repository response. Refresh and try again.';
  }
  if (errorCode === 'protocol_error' || errorCode === 'invalid_response' || errorCode === 'output_too_large') return 'The GitHub query session could not be read. Refresh and try again.';
  if (errorCode === 'teardown_failed') return 'The GitHub query did not close cleanly. Try refreshing again.';
  return 'Could not load GitHub repositories. Refresh and try again.';
}

const nextRequestId = createRequestIdFactory('github');

/**
 * Runs a non-interactive, authenticated gh query inside the persistent guest.
 *
 * Two gh calls in one guest session, started together so their start-up and
 * network round trips overlap: `user` verifies the login while one paginated
 * REST listing streams rows, most recently pushed first. The listing pipes
 * through the shell, which prints the account block first and then passes
 * each page on as it arrives, so the app can show page one early. REST rather
 * than GraphQL on purpose: REST silently skips SAML-protected org repos, while
 * a GraphQL error makes gh dump raw JSON instead of the --jq rows. The repos
 * end marker starts on a fresh line because a failing gh prints its JSON
 * error body without a trailing newline.
 */
export function buildGithubRepositoryListCommand(): string {
  return buildZshScriptCommand(
    `set -e; mkdir -p /workspace/projects; cd /workspace/projects; set +e; export GH_PAGER=cat; export PAGER=cat; export NO_COLOR=1; export GH_NO_UPDATE_NOTIFIER=1; export GH_PROMPT_DISABLED=1; accountFile=$(mktemp 2>/dev/null) || accountFile="/tmp/horus-github-account-$$"; trap 'rm -f "$accountFile"' EXIT; gh api user --jq '[.login, .avatar_url] | @tsv' >"$accountFile" 2>/dev/null & accountPid=$!; gh api --paginate 'user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&direction=desc&per_page=${GITHUB_REPO_LIST_PAGE_SIZE}' --jq '.[] | [.name, .full_name] | @tsv' 2>/dev/null | { wait "$accountPid"; accountExitCode=$?; printf '%s\\n' '${GITHUB_ACCOUNT_BEGIN}'; if [ "$accountExitCode" -eq 0 ]; then cat "$accountFile"; fi; printf '%s|%s\\n' '${GITHUB_ACCOUNT_END}' "$accountExitCode"; if [ "$accountExitCode" -ne 0 ]; then exit "$accountExitCode"; fi; printf '%s\\n' '${GITHUB_REPO_LIST_BEGIN}'; cat; }; repoExitCode=\${pipestatus[1]}; printf '\\n%s|%s\\n' '${GITHUB_REPO_LIST_END}' "$repoExitCode"; exit "$repoExitCode"`,
  );
}

export function stripTerminalControlSequences(value: string): string {
  return value
    // Stop at the first BEL or ST; spanning two OSC frames deletes query data.
    .replace(/\u001b\](?:[^\u0007\u001b]|\u001b(?!\\))*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r/g, '');
}

type ParsedMarkerBlock = Readonly<{
  beginLine: number;
  endLine: number;
  lines: readonly string[];
  exitCode: number;
}>;

function parseMarkerBlock(
  lines: readonly string[],
  beginMarker: string,
  endMarker: string,
  startAt = 0,
): ParsedMarkerBlock | undefined {
  let beginLine = -1;
  for (let index = startAt; index < lines.length; index += 1) {
    if (lines[index] === beginMarker) {
      beginLine = index;
      break;
    }
  }
  if (beginLine < 0) return undefined;

  const endPattern = new RegExp(`^${endMarker}\\|([0-9]{1,3})$`);
  for (let index = beginLine + 1; index < lines.length; index += 1) {
    const match = endPattern.exec(lines[index]);
    if (match === null) continue;
    const exitCode = Number(match[1]);
    if (!Number.isSafeInteger(exitCode) || exitCode < 0 || exitCode > 255) return undefined;
    return {beginLine, endLine: index, lines: lines.slice(beginLine + 1, index), exitCode};
  }
  return undefined;
}

function safeGithubAvatarUrl(value: string): string | undefined {
  const withoutQuery = value.split(/[?#]/, 1)[0];
  return GITHUB_AVATAR_PATH_PATTERN.test(withoutQuery) ? withoutQuery : undefined;
}

/**
 * The project entry for an `owner/name` GitHub repository, or undefined when
 * either part could escape the projects directory or is not a GitHub name.
 */
export function githubRepositoryFromFullName(nameWithOwner: string): ProjectSummary | undefined {
  const separator = nameWithOwner.indexOf('/');
  if (separator <= 0) return undefined;
  const owner = nameWithOwner.slice(0, separator);
  const name = nameWithOwner.slice(separator + 1);
  if (!GITHUB_REPO_LIST_OWNER_PATTERN.test(owner) || !isSafeGithubRepositoryName(name)) return undefined;
  return {name, path: nameWithOwner, remote: `https://github.com/${nameWithOwner}.git`};
}

/** Validated, de-duplicated rows in gh's order, or undefined at the first unreadable row. */
function parseRepositoryRows(lines: readonly string[]): ProjectSummary[] | undefined {
  const repositories: ProjectSummary[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.length === 0) continue;
    const fields = line.split('\t');
    if (fields.length !== 2) return undefined;
    const [name, nameWithOwner] = fields;
    const repository = githubRepositoryFromFullName(nameWithOwner);
    if (repository === undefined || repository.name !== name) return undefined;
    if (seen.has(nameWithOwner)) continue;
    seen.add(nameWithOwner);
    repositories.push(repository);
  }
  return repositories;
}

type ParsedAccount =
  | Readonly<{kind: 'success'; account: GithubAccount; endLine: number}>
  | Extract<GithubRepositoryListResult, {kind: 'error'}>;

function parseAccountBlock(lines: readonly string[]): ParsedAccount {
  const accountBlock = parseMarkerBlock(lines, GITHUB_ACCOUNT_BEGIN, GITHUB_ACCOUNT_END);
  if (accountBlock === undefined) return {kind: 'error', errorCode: 'invalid_output', outputIssue: 'account_marker_missing_or_incomplete'};
  if (accountBlock.exitCode !== 0) return {kind: 'error', errorCode: 'command_failed', exitCode: accountBlock.exitCode};
  if (accountBlock.lines.length !== 1) return {kind: 'error', errorCode: 'invalid_output', outputIssue: 'account_record_invalid'};
  const accountFields = accountBlock.lines[0].split('\t');
  if (accountFields.length !== 2 || !GITHUB_USERNAME_PATTERN.test(accountFields[0])) {
    return {kind: 'error', errorCode: 'invalid_output', outputIssue: 'account_record_invalid'};
  }
  const avatarUrl = safeGithubAvatarUrl(accountFields[1]);
  return {
    kind: 'success',
    account: {username: accountFields[0], ...(avatarUrl === undefined ? {} : {avatarUrl})},
    endLine: accountBlock.endLine,
  };
}

/** Parses only the exact marker block emitted by buildGithubRepositoryListCommand. */
export function parseGithubRepositoryListOutput(output: string): GithubRepositoryListResult {
  const lines = stripTerminalControlSequences(output).split('\n');
  const parsedAccount = parseAccountBlock(lines);
  if (parsedAccount.kind === 'error') return parsedAccount;
  const {account} = parsedAccount;

  const repoBlock = parseMarkerBlock(lines, GITHUB_REPO_LIST_BEGIN, GITHUB_REPO_LIST_END, parsedAccount.endLine + 1);
  if (repoBlock === undefined) return {kind: 'error', account, errorCode: 'invalid_output', outputIssue: 'repositories_marker_missing_or_incomplete'};
  if (repoBlock.exitCode !== 0) return {kind: 'error', account, errorCode: 'command_failed', exitCode: repoBlock.exitCode};

  const repositories = parseRepositoryRows(repoBlock.lines);
  if (repositories === undefined) return {kind: 'error', account, errorCode: 'invalid_output', outputIssue: 'repository_row_invalid'};
  return {kind: 'success', account, repositories};
}

/**
 * The verified account and every complete repository row received so far,
 * while gh is still paging. Undefined until the account block has passed, or
 * when a row so far cannot be read (the final parse then reports why).
 */
export function parseGithubRepositoryListProgress(output: string): GithubRepositoryListProgress | undefined {
  const lines = stripTerminalControlSequences(output).split('\n');
  const parsedAccount = parseAccountBlock(lines);
  if (parsedAccount.kind === 'error') return undefined;
  let beginLine = -1;
  for (let index = parsedAccount.endLine + 1; index < lines.length; index += 1) {
    if (lines[index] === GITHUB_REPO_LIST_BEGIN) {
      beginLine = index;
      break;
    }
  }
  if (beginLine < 0) return {account: parsedAccount.account, repositories: []};
  // The last element is a line still being written (or empty after a newline).
  const rowLines: string[] = [];
  for (let index = beginLine + 1; index < lines.length - 1; index += 1) {
    if (lines[index].startsWith(`${GITHUB_REPO_LIST_END}|`)) break;
    rowLines.push(lines[index]);
  }
  const repositories = parseRepositoryRows(rowLines);
  return repositories === undefined ? undefined : {account: parsedAccount.account, repositories};
}

function appendChunk(chunks: Uint8Array[], chunk: Uint8Array, currentBytes: number): number {
  if (currentBytes + chunk.byteLength > GITHUB_REPO_LIST_MAX_OUTPUT_BYTES) return -1;
  chunks.push(chunk.slice());
  return currentBytes + chunk.byteLength;
}

function joinChunks(chunks: readonly Uint8Array[], byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Executes the list command through the same bounded PTY contract as the
 * terminal UI. `onProgress` receives the growing list while gh pages; when the
 * query is cut short after rows arrived, those rows come back as a truncated
 * success instead of an error.
 */
export async function listGithubRepositories(
  client: TerminalSessionClient = new TerminalSessionClient(),
  onAccount?: (account: GithubAccount) => void,
  onProgress?: (progress: GithubRepositoryListProgress) => void,
): Promise<GithubRepositoryListResult> {
  const started = await client.startSession(nextRequestId('list-start'), {
    command: buildGithubRepositoryListCommand(),
    toolchain: 'github',
    // A background query, not an app the user opened.
    countsAgainstSessionLimit: false,
  });
  if (started.kind === 'error') {
    client.dispose();
    return {kind: 'error', errorCode: started.errorCode};
  }

  return new Promise(resolve => {
    const chunks: Uint8Array[] = [];
    let outputBytes = 0;
    let accountPublished = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const clearTimer = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const finish = (result: GithubRepositoryListResult) => {
      if (settled) return;
      settled = true;
      clearTimer();
      client.dispose();
      resolve(result);
    };
    const accountFromOutput = (): GithubAccount | undefined => {
      const accountOutput = parseGithubRepositoryListOutput(joinChunks(chunks, outputBytes));
      return accountOutput.account;
    };
    const publishAccount = () => {
      if (accountPublished) return;
      const account = accountFromOutput();
      if (account === undefined) return;
      accountPublished = true;
      onAccount?.(account);
    };
    let progressParsedBytes = 0;
    let publishedRows = 0;
    const publishProgress = () => {
      if (!accountPublished || outputBytes - progressParsedBytes < GITHUB_REPO_LIST_PROGRESS_BYTES) return;
      progressParsedBytes = outputBytes;
      const progress = parseGithubRepositoryListProgress(joinChunks(chunks, outputBytes));
      if (progress === undefined || progress.repositories.length <= publishedRows) return;
      publishedRows = progress.repositories.length;
      onProgress?.(progress);
    };
    // Rows that made it through before a timeout or size cap are still a usable list.
    const partialOr = (error: GithubRepositoryListResult): GithubRepositoryListResult => {
      const progress = parseGithubRepositoryListProgress(joinChunks(chunks, outputBytes));
      if (progress === undefined || progress.repositories.length === 0) return error;
      return {kind: 'success', account: progress.account, repositories: progress.repositories, truncated: true};
    };
    const stopAndFinish = async (result: GithubRepositoryListResult) => {
      if (settled) return;
      settled = true;
      clearTimer();
      client.dispose();
      const stopped = await client.stopSession(nextRequestId('list-stop'), started.sessionId, 'screen_detach');
      client.dispose();
      if (stopped.kind === 'error' || stopped.kind === 'incomplete') {
        resolve({kind: 'error', errorCode: 'teardown_failed'});
        return;
      }
      const account = result.kind === 'error' && result.account === undefined ? accountFromOutput() : undefined;
      resolve(account === undefined || result.kind === 'success' ? result : {...result, account});
    };

    const attachment: TerminalSessionAttachment = {
      onOutput: chunk => {
        if (settled) return;
        const nextBytes = appendChunk(chunks, chunk.bytes, outputBytes);
        if (nextBytes < 0) {
          void stopAndFinish(partialOr({kind: 'error', errorCode: 'output_too_large'}));
          return;
        }
        outputBytes = nextBytes;
        publishAccount();
        publishProgress();
      },
      onExit: exit => {
        if (settled) return;
        const parsed = parseGithubRepositoryListOutput(joinChunks(chunks, outputBytes));
        if (parsed.kind === 'error') {
          finish(parsed);
          return;
        }
        if (exit.exitCode !== undefined && exit.exitCode !== 0) {
          finish({kind: 'error', errorCode: 'command_failed', exitCode: exit.exitCode});
          return;
        }
        finish(parsed);
      },
      onProtocolError: () => {
        void stopAndFinish({kind: 'error', errorCode: 'protocol_error'});
      },
    };

    void (async () => {
      try {
        const subscription = await client.attachAndSubscribe(
          nextRequestId('list-subscribe'),
          started.sessionId,
          attachment,
        );
        if (subscription.kind === 'error') {
          await stopAndFinish({kind: 'error', errorCode: subscription.errorCode});
          return;
        }
        if (!settled) {
          timer = setTimeout(() => {
            void stopAndFinish(partialOr({kind: 'error', errorCode: 'timeout'}));
          }, GITHUB_REPO_LIST_TIMEOUT_MS);
        }
      } catch {
        await stopAndFinish({kind: 'error', errorCode: 'invalid_response'});
      }
    })();
  });
}
