import {buildZshScriptCommand} from '../terminal/commandFactory';
import {createRequestIdFactory} from '../terminal/requestIds';
import {
  TerminalSessionClient,
  type TerminalSessionAttachment,
} from '../terminal/session/sessionClient';
import {stripTerminalControlSequences} from './githubRepositories';

/** How many recently pushed repositories the GitHub screen lists. */
export const GITHUB_PROFILE_REPO_COUNT = 10 as const;
export const GITHUB_PROFILE_TIMEOUT_MS = 30_000 as const;
// The calendar is about 2.5 KB and ten repositories about 1 KB; anything far past that is not ours.
const GITHUB_PROFILE_MAX_OUTPUT_BYTES = 64 * 1024;

const PROFILE_BEGIN = 'HORUS_GITHUB_PROFILE_BEGIN';
const PROFILE_END = 'HORUS_GITHUB_PROFILE_END';
const REPOS_BEGIN = 'HORUS_GITHUB_RECENT_BEGIN';
const REPOS_END = 'HORUS_GITHUB_RECENT_END';
const REPO_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const REPO_OWNER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,38}$/;

/** One week column of the contribution graph: counts by weekday, 0 = Sunday. Days outside the year are absent. */
export type ContributionWeek = readonly (number | undefined)[];

export type GithubProfile = Readonly<{
  login: string;
  name?: string;
  bio?: string;
  followers: number;
  following: number;
  publicRepos: number;
  totalContributions: number;
  weeks: readonly ContributionWeek[];
}>;

export type GithubRecentRepository = Readonly<{
  name: string;
  fullName: string;
  isPrivate: boolean;
  stars: number;
  pushedAtMs?: number;
  language?: string;
}>;

export type GithubProfileResult =
  | Readonly<{kind: 'success'; profile?: GithubProfile; repositories?: readonly GithubRecentRepository[]}>
  | Readonly<{kind: 'error'; errorCode: string}>;

const nextRequestId = createRequestIdFactory('github-profile');

/**
 * Two gh calls side by side in one guest session: GraphQL for the profile and
 * the contribution calendar (viewer-only fields, so SAML-protected orgs never
 * fail it), and REST for the recently pushed repositories, which skips
 * SAML-protected org repositories instead of erroring. Each half prints its own
 * block and exit code, so one failing still lets the other show.
 */
export function buildGithubProfileCommand(): string {
  const query = 'query{viewer{login name bio followers{totalCount} following{totalCount} repositories(ownerAffiliations:OWNER,privacy:PUBLIC){totalCount} contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{weekday contributionCount}}}}}}';
  const profileJq = '.data.viewer | [.login, (.name // ""), (.bio // ""), (.followers.totalCount|tostring), (.following.totalCount|tostring), (.repositories.totalCount|tostring), (.contributionsCollection.contributionCalendar.totalContributions|tostring), (.contributionsCollection.contributionCalendar.weeks | map(.contributionDays | map("\\(.weekday):\\(.contributionCount)") | join(",")) | join(";"))] | @tsv';
  const reposJq = '.[] | [.name, .full_name, (if .private then "1" else "0" end), (.stargazers_count|tostring), (.pushed_at // ""), (.language // "")] | @tsv';
  return buildZshScriptCommand(
    `set +e; export GH_PAGER=cat; export PAGER=cat; export NO_COLOR=1; export GH_NO_UPDATE_NOTIFIER=1; export GH_PROMPT_DISABLED=1; profileFile=$(mktemp 2>/dev/null) || profileFile="/tmp/horus-github-profile-$$"; reposFile=$(mktemp 2>/dev/null) || reposFile="/tmp/horus-github-recent-$$"; trap 'rm -f "$profileFile" "$reposFile"' EXIT; gh api graphql -f query='${query}' --jq '${profileJq}' >"$profileFile" 2>/dev/null & profilePid=$!; gh api 'user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&direction=desc&per_page=${GITHUB_PROFILE_REPO_COUNT}' --jq '${reposJq}' >"$reposFile" 2>/dev/null & reposPid=$!; wait "$profilePid"; profileExit=$?; wait "$reposPid"; reposExit=$?; printf '%s\\n' '${PROFILE_BEGIN}'; cat "$profileFile"; printf '\\n%s|%s\\n' '${PROFILE_END}' "$profileExit"; printf '%s\\n' '${REPOS_BEGIN}'; cat "$reposFile"; printf '\\n%s|%s\\n' '${REPOS_END}' "$reposExit"`,
  );
}

/** Lines between a begin marker and its `END|exit` line, when the half exited 0. */
function block(lines: readonly string[], begin: string, end: string): string[] | undefined {
  const start = lines.lastIndexOf(begin);
  if (start < 0) return undefined;
  const stop = lines.findIndex((line, index) => index > start && line.startsWith(`${end}|`));
  if (stop < 0 || lines[stop] !== `${end}|0`) return undefined;
  return lines.slice(start + 1, stop).filter(line => line.length > 0);
}

/** Undoes jq's @tsv escaping. */
function unescapeTsv(value: string): string {
  return value.replace(/\\([tnr\\])/g, (_, code: string) => (code === 't' ? '\t' : code === 'n' ? '\n' : code === 'r' ? '\r' : '\\'));
}

function count(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d{1,9}$/.test(value)) return undefined;
  return Number(value);
}

function parseWeeks(value: string): ContributionWeek[] | undefined {
  if (value.length === 0) return [];
  const weeks: ContributionWeek[] = [];
  for (const week of value.split(';')) {
    const days: (number | undefined)[] = new Array(7).fill(undefined);
    for (const day of week.split(',')) {
      const match = /^([0-6]):(\d{1,6})$/.exec(day);
      if (match === null) return undefined;
      days[Number(match[1])] = Number(match[2]);
    }
    weeks.push(days);
  }
  // A year is 53 weeks at most; more means the output is not what we asked for.
  return weeks.length <= 54 ? weeks : undefined;
}

function parseProfile(lines: readonly string[] | undefined): GithubProfile | undefined {
  const fields = lines?.[0]?.split('\t');
  if (fields === undefined || fields.length !== 8) return undefined;
  const [login, name, bio, followers, following, publicRepos, total, weeksField] = fields;
  const weeks = parseWeeks(weeksField);
  const numbers = [count(followers), count(following), count(publicRepos), count(total)];
  if (!REPO_OWNER_PATTERN.test(login) || weeks === undefined || numbers.some(value => value === undefined)) return undefined;
  const cleanName = unescapeTsv(name).trim();
  const cleanBio = unescapeTsv(bio).trim();
  return {
    login,
    ...(cleanName.length === 0 ? {} : {name: cleanName.slice(0, 120)}),
    ...(cleanBio.length === 0 ? {} : {bio: cleanBio.slice(0, 300)}),
    followers: numbers[0] ?? 0,
    following: numbers[1] ?? 0,
    publicRepos: numbers[2] ?? 0,
    totalContributions: numbers[3] ?? 0,
    weeks,
  };
}

function parseRepositories(lines: readonly string[] | undefined): GithubRecentRepository[] | undefined {
  if (lines === undefined) return undefined;
  const repositories: GithubRecentRepository[] = [];
  for (const line of lines) {
    const [name, fullName, isPrivate, stars, pushedAt, language] = line.split('\t');
    const [owner, repoName] = fullName?.split('/') ?? [];
    const starCount = count(stars);
    if (name === undefined || !REPO_NAME_PATTERN.test(name) || owner === undefined || !REPO_OWNER_PATTERN.test(owner) || repoName !== name || starCount === undefined) continue;
    const pushedAtMs = pushedAt === undefined ? NaN : Date.parse(pushedAt);
    const cleanLanguage = language === undefined ? '' : unescapeTsv(language).trim();
    repositories.push({
      name,
      fullName,
      isPrivate: isPrivate === '1',
      stars: starCount,
      ...(Number.isFinite(pushedAtMs) ? {pushedAtMs} : {}),
      ...(cleanLanguage.length === 0 ? {} : {language: cleanLanguage.slice(0, 40)}),
    });
  }
  return repositories;
}

export function parseGithubProfileOutput(output: string): GithubProfileResult {
  const lines = stripTerminalControlSequences(output).split('\n');
  const profile = parseProfile(block(lines, PROFILE_BEGIN, PROFILE_END));
  const repositories = parseRepositories(block(lines, REPOS_BEGIN, REPOS_END));
  if (profile === undefined && repositories === undefined) return {kind: 'error', errorCode: 'command_failed'};
  return {
    kind: 'success',
    ...(profile === undefined ? {} : {profile}),
    ...(repositories === undefined ? {} : {repositories}),
  };
}

/** Runs the profile query as a background guest session and parses what came back. */
export async function loadGithubProfile(client: TerminalSessionClient = new TerminalSessionClient()): Promise<GithubProfileResult> {
  const started = await client.startSession(nextRequestId('start'), {
    command: buildGithubProfileCommand(),
    toolchain: 'github',
    countsAgainstSessionLimit: false,
  });
  if (started.kind === 'error') {
    client.dispose();
    return {kind: 'error', errorCode: started.errorCode};
  }
  return new Promise(resolve => {
    // Bytes are joined and decoded once at exit: Hermes' TextDecoder polyfill
    // (fast-text-encoding) throws on {stream: true}.
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result: GithubProfileResult) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      client.dispose();
      resolve(result);
    };
    const stopAndFinish = async (result: GithubProfileResult) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      await client.stopSession(nextRequestId('stop'), started.sessionId, 'screen_detach').catch(() => undefined);
      client.dispose();
      resolve(result);
    };
    const attachment: TerminalSessionAttachment = {
      onOutput: chunk => {
        if (settled) return;
        if (bytes + chunk.bytes.byteLength > GITHUB_PROFILE_MAX_OUTPUT_BYTES) {
          void stopAndFinish({kind: 'error', errorCode: 'output_too_large'});
          return;
        }
        chunks.push(chunk.bytes.slice());
        bytes += chunk.bytes.byteLength;
      },
      onExit: () => {
        const joined = new Uint8Array(bytes);
        let offset = 0;
        for (const part of chunks) {
          joined.set(part, offset);
          offset += part.byteLength;
        }
        finish(parseGithubProfileOutput(new TextDecoder().decode(joined)));
      },
      onProtocolError: () => {
        void stopAndFinish({kind: 'error', errorCode: 'protocol_error'});
      },
    };
    void (async () => {
      try {
        const subscription = await client.attachAndSubscribe(nextRequestId('subscribe'), started.sessionId, attachment);
        if (subscription.kind === 'error') {
          await stopAndFinish({kind: 'error', errorCode: subscription.errorCode});
          return;
        }
        if (!settled) timer = setTimeout(() => { void stopAndFinish({kind: 'error', errorCode: 'timeout'}); }, GITHUB_PROFILE_TIMEOUT_MS);
      } catch {
        await stopAndFinish({kind: 'error', errorCode: 'invalid_response'});
      }
    })();
  });
}
