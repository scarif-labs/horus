import React from 'react';
import {Image, Linking, RefreshControl, ScrollView, StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent} from 'react-native';
import {AnchoredMenu, AnchoredMenuDivider, AnchoredMenuItem, type MenuAnchor} from '../desktop/AnchoredMenu';
import {useTheme} from '../desktop/ThemeContext';
import {
  loadGithubProfile,
  type ContributionWeek,
  type GithubProfile,
  type GithubProfileResult,
  type GithubRecentRepository,
} from '../projects/githubProfile';
import type {GithubAccount} from '../projects/githubRepositories';
import {ScreenShell} from '../screen/ScreenShell';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {QuestionHeader} from './controls/QuestionHeader';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

/** The harnesses a repository can be opened in from here. */
export type GithubRepoHarness = 'claude' | 'codex' | 'opencode';

const HARNESSES: readonly Readonly<{id: GithubRepoHarness; title: string}>[] = [
  {id: 'claude', title: 'Claude Code'},
  {id: 'codex', title: 'Codex'},
  {id: 'opencode', title: 'OpenCode'},
];

export type GithubAccountScreenProps = Readonly<{
  account: GithubAccount;
  onBack: () => void;
  onLogout: () => void;
  error?: string;
  /** Names of projects already in /workspace/projects, to mark repositories that are on the phone. */
  localProjectNames?: readonly string[];
  /** Opens the harness's project picker with this repository selected. */
  onOpenRepo?: (repository: GithubRecentRepository, harness: GithubRepoHarness) => void;
  loadProfile?: () => Promise<GithubProfileResult>;
}>;

type Loaded = Readonly<{profile?: GithubProfile; repositories?: readonly GithubRecentRepository[]}>;

// The last load per login, so reopening the screen shows it at once while a fresh one runs.
const lastLoaded = new Map<string, Loaded>();

/** Test-only. */
export function resetGithubProfileCacheForTests(): void {
  lastLoaded.clear();
}

/** GitHub's own colours for the languages people most often push from a phone; others get the theme's muted ink. */
const LANGUAGE_COLORS: Readonly<Record<string, string>> = {
  'C': '#555555', 'C#': '#178600', 'C++': '#f34b7d', CSS: '#563d7c', Dart: '#00B4AB', Go: '#00ADD8', HTML: '#e34c26',
  Java: '#b07219', JavaScript: '#f1e05a', Kotlin: '#A97BFF', Lua: '#000080', Nix: '#7e7eff', PHP: '#4F5D95',
  Python: '#3572A5', Ruby: '#701516', Rust: '#dea584', Shell: '#89e051', Solidity: '#AA6746', Swift: '#F05138',
  TypeScript: '#3178c6', Vue: '#41b883', Zig: '#ec915c',
};

/** "today", "3d ago", "5mo ago". */
export function pushedAgo(pushedAtMs: number, nowMs: number): string {
  const days = Math.floor(Math.max(0, nowMs - pushedAtMs) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days}d ago`;
  if (days < 60) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/** 0 for no contributions, else 1–4 by quartile of the year's non-zero days, as GitHub draws it. */
export function contributionLevels(weeks: readonly ContributionWeek[]): (count: number) => 0 | 1 | 2 | 3 | 4 {
  const counts = weeks.flatMap(week => week.filter((day): day is number => day !== undefined && day > 0)).sort((a, b) => a - b);
  const at = (fraction: number) => counts[Math.min(counts.length - 1, Math.floor(fraction * counts.length))] ?? 0;
  const [q1, q2, q3] = [at(0.25), at(0.5), at(0.75)];
  return count => (count <= 0 ? 0 : count <= q1 ? 1 : count <= q2 ? 2 : count <= q3 ? 3 : 4);
}

export function GithubAccountScreen({
  account,
  onBack,
  onLogout,
  error,
  localProjectNames = [],
  onOpenRepo,
  loadProfile = loadGithubProfile,
}: GithubAccountScreenProps): React.JSX.Element {
  const theme = useTheme();
  const profileUrl = `https://github.com/${encodeURIComponent(account.username)}`;
  const [loaded, setLoaded] = React.useState<Loaded | undefined>(() => lastLoaded.get(account.username));
  const [loading, setLoading] = React.useState(false);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [menu, setMenu] = React.useState<Readonly<{repository: GithubRecentRepository; anchor: MenuAnchor}> | undefined>();
  const mountedRef = React.useRef(true);
  React.useEffect(() => () => { mountedRef.current = false; }, []);

  const refresh = React.useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    const result = await loadProfile().catch(() => ({kind: 'error', errorCode: 'internal_error'} as const));
    if (!mountedRef.current) return;
    setLoading(false);
    if (result.kind === 'error') {
      setLoadFailed(true);
      return;
    }
    const next = {profile: result.profile, repositories: result.repositories};
    lastLoaded.set(account.username, next);
    setLoaded(next);
  }, [account.username, loadProfile]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  const openUrl = React.useCallback((url: string) => {
    // The screen stays usable when no browser can open the link.
    Linking.openURL(url).catch(() => undefined);
  }, []);

  const profile = loaded?.profile;
  const onPhone = new Set(localProjectNames);

  return (
    <ScreenShell backgroundColor={theme.windowBg} testID="github-account-screen">
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl colors={[theme.accent]} onRefresh={() => { void refresh(); }} progressBackgroundColor={theme.panelRaised} refreshing={loading && loaded !== undefined} />}>
        <QuestionHeader backLabel="Accounts" backTestID="github-account-back" onBack={onBack} title="GitHub" />

        {/* Who: avatar, name, login, bio, and the counts GitHub shows under them. */}
        <View style={styles.identity}>
          <View style={[styles.avatarFrame, {backgroundColor: theme.accentDim, borderColor: theme.borderSoft}]}>
            {account.avatarUrl === undefined ? (
              <Text style={[styles.avatarFallback, {color: theme.accent}]} testID="github-account-avatar-fallback">GH</Text>
            ) : (
              <Image accessibilityLabel={`${account.username} GitHub profile image`} source={{uri: account.avatarUrl}} style={styles.avatar} testID="github-account-avatar" />
            )}
          </View>
          <View style={styles.identityText}>
            {profile?.name === undefined ? null : (
              <Text numberOfLines={1} style={[styles.name, {color: theme.ink}]} testID="github-account-name">{profile.name}</Text>
            )}
            <Pressable accessibilityLabel="Open GitHub profile" accessibilityRole="link" onPress={() => openUrl(profileUrl)} testID="github-account-profile-link">
              <Text numberOfLines={1} style={[profile?.name === undefined ? styles.name : styles.login, {color: profile?.name === undefined ? theme.ink : theme.accent}]} testID="github-account-username">
                @{account.username}
              </Text>
            </Pressable>
          </View>
        </View>
        {profile?.bio === undefined ? null : (
          <Text numberOfLines={3} style={[styles.bio, {color: theme.muted}]} testID="github-account-bio">{profile.bio}</Text>
        )}
        {profile === undefined ? null : (
          <View style={styles.stats} testID="github-account-stats">
            <Stat label="followers" value={profile.followers} />
            <Text style={[styles.statDot, {color: theme.subdued}]}>·</Text>
            <Stat label="following" value={profile.following} />
            <Text style={[styles.statDot, {color: theme.subdued}]}>·</Text>
            <Stat label="public repos" value={profile.publicRepos} />
          </View>
        )}

        {loadFailed && loaded === undefined ? (
          <View style={styles.section}>
            <Notice body="Check your connection, then try again." title="Couldn’t load your GitHub activity" tone="danger" />
            <HorusButton label="Try again" onPress={() => { void refresh(); }} style={styles.retry} testID="github-account-retry" />
          </View>
        ) : null}

        {/* Activity: the year's contribution graph. */}
        {loadFailed && loaded === undefined ? null : (
          <View style={[styles.card, {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft}]} testID="github-account-activity">
            <Text style={[styles.cardTitle, {color: theme.ink}]} testID="github-account-contributions">
              {profile === undefined
                ? 'Loading your activity…'
                : `${profile.totalContributions.toLocaleString()} contribution${profile.totalContributions === 1 ? '' : 's'} in the last year`}
            </Text>
            <ContributionGraph weeks={profile?.weeks} />
          </View>
        )}

        {/* Recently pushed repositories. */}
        {loaded?.repositories === undefined || loaded.repositories.length === 0 ? null : (
          <View style={styles.section}>
            <Text style={[styles.sectionCaption, {color: theme.subdued}]}>RECENTLY PUSHED</Text>
            <View style={[styles.repoCard, {backgroundColor: theme.panelRaised, borderColor: theme.borderSoft}]}>
              {loaded.repositories.map((repository, index) => (
                <RepoRow
                  key={repository.fullName}
                  first={index === 0}
                  login={account.username}
                  onPhone={onPhone.has(repository.name)}
                  onPress={event => setMenu({repository, anchor: {x: event.nativeEvent.pageX, y: event.nativeEvent.pageY}})}
                  repository={repository}
                />
              ))}
            </View>
            <Text style={[styles.hint, {color: theme.subdued}]}>Tap a repository to open it in a harness.</Text>
          </View>
        )}

        <View style={styles.footer}>
          {error === undefined ? null : (
            <View style={styles.errorWrap}>
              <Notice body={error} bodyTestID="github-account-error" title="Could not log out" tone="danger" />
            </View>
          )}
          <HorusButton label="Log out of GitHub" onPress={onLogout} testID="github-account-logout" variant="destructive" />
        </View>
      </ScrollView>

      <AnchoredMenu
        anchor={menu?.anchor ?? {x: 0, y: 0}}
        onClose={() => setMenu(undefined)}
        testID="github-repo-menu"
        title={menu?.repository.name ?? ''}
        visible={menu !== undefined}>
        {menu === undefined ? null : (
          <>
            {onOpenRepo === undefined ? null : HARNESSES.map(harness => (
              <AnchoredMenuItem
                key={harness.id}
                detail={onPhone.has(menu.repository.name) ? 'On this phone' : 'Clones it first'}
                mark="›"
                onPress={() => { setMenu(undefined); onOpenRepo(menu.repository, harness.id); }}
                testID={`github-repo-open-${harness.id}`}
                title={`Open in ${harness.title}`}
              />
            ))}
            {onOpenRepo === undefined ? null : <AnchoredMenuDivider />}
            <AnchoredMenuItem
              mark="↗"
              onPress={() => { setMenu(undefined); openUrl(`https://github.com/${menu.repository.fullName}`); }}
              testID="github-repo-view"
              title="View on GitHub"
            />
          </>
        )}
      </AnchoredMenu>
    </ScreenShell>
  );
}

function Stat({value, label}: Readonly<{value: number; label: string}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <Text style={[styles.stat, {color: theme.muted}]}>
      <Text style={[styles.statValue, {color: theme.ink}]}>{value.toLocaleString()}</Text>{` ${label}`}
    </Text>
  );
}

const GRAPH_GAP = 2;
const LEVEL_OPACITY = [1, 0.3, 0.52, 0.76, 1] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const PLACEHOLDER_WEEKS: readonly ContributionWeek[] = Array.from({length: 53}, () => [0, 0, 0, 0, 0, 0, 0]);

/**
 * The year as GitHub draws it: a column per week, Sunday at the top, squares
 * in the theme accent getting stronger with each quartile. The squares size
 * to fill the card's width; month names sit over the week each month starts.
 */
export function ContributionGraph({weeks, nowMs = Date.now()}: Readonly<{weeks?: readonly ContributionWeek[]; nowMs?: number}>): React.JSX.Element {
  const theme = useTheme();
  const [width, setWidth] = React.useState(0);
  const shown = weeks ?? PLACEHOLDER_WEEKS;
  const level = React.useMemo(() => contributionLevels(shown), [shown]);
  const columns = Math.max(1, shown.length);
  const cell = width > 0 ? Math.max(2, Math.floor((width - GRAPH_GAP * (columns - 1)) / columns)) : 0;
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  // The last column is this week, so each column's Sunday is a whole number of weeks back.
  const today = new Date(nowMs);
  const lastSunday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay());
  const months: {index: number; label: string}[] = [];
  shown.forEach((_, index) => {
    const sunday = new Date(lastSunday.getFullYear(), lastSunday.getMonth(), lastSunday.getDate() - 7 * (columns - 1 - index));
    const previous = months[months.length - 1];
    if (sunday.getDate() <= 7 && (previous === undefined || index - previous.index >= 3)) months.push({index, label: MONTHS[sunday.getMonth()]});
  });

  return (
    <View
      accessibilityLabel={weeks === undefined ? 'Contribution graph loading' : 'Contribution graph for the last year'}
      onLayout={onLayout}
      style={styles.graph}
      testID="github-contribution-graph">
      {cell === 0 ? null : (
        <>
          <View style={[styles.monthRow, {height: 14}]}>
            {weeks === undefined ? null : months.map(month => (
              <Text key={month.index} style={[styles.month, {color: theme.subdued, left: month.index * (cell + GRAPH_GAP)}]}>{month.label}</Text>
            ))}
          </View>
          <View style={styles.weeks}>
            {shown.map((week, weekIndex) => (
              <View key={weekIndex} style={{gap: GRAPH_GAP}}>
                {week.map((count, day) => {
                  const value = level(count ?? 0);
                  return (
                    <View
                      key={day}
                      style={{
                        backgroundColor: count === undefined ? 'transparent' : value === 0 ? theme.borderSoft : theme.accent,
                        borderRadius: Math.max(1, Math.round(cell / 4)),
                        height: cell,
                        opacity: count === undefined ? 0 : LEVEL_OPACITY[value],
                        width: cell,
                      }}
                    />
                  );
                })}
              </View>
            ))}
          </View>
          <View style={styles.legend}>
            <Text style={[styles.legendText, {color: theme.subdued}]}>Less</Text>
            {LEVEL_OPACITY.map((opacity, value) => (
              <View key={value} style={[styles.legendCell, {backgroundColor: value === 0 ? theme.borderSoft : theme.accent, opacity}]} />
            ))}
            <Text style={[styles.legendText, {color: theme.subdued}]}>More</Text>
          </View>
        </>
      )}
    </View>
  );
}

function RepoRow({
  repository,
  login,
  onPhone,
  first,
  onPress,
}: Readonly<{repository: GithubRecentRepository; login: string; onPhone: boolean; first: boolean; onPress: (event: GestureResponderEvent) => void}>): React.JSX.Element {
  const theme = useTheme();
  const owner = repository.fullName.split('/')[0];
  const meta = [
    repository.stars > 0 ? `★ ${repository.stars.toLocaleString()}` : undefined,
    repository.pushedAtMs === undefined ? undefined : pushedAgo(repository.pushedAtMs, Date.now()),
  ].filter((part): part is string => part !== undefined);
  return (
    <Pressable
      accessibilityHint="Opens a menu to open it in a harness or on GitHub"
      accessibilityLabel={`${repository.fullName}${repository.isPrivate ? ', private' : ''}${onPhone ? ', on this phone' : ''}`}
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.repo, !first && {borderTopColor: theme.borderSoft, borderTopWidth: StyleSheet.hairlineWidth}]}
      testID={`github-repo-${repository.fullName}`}>
      <View style={styles.repoText}>
        <Text numberOfLines={1} style={[styles.repoName, {color: theme.ink}]}>
          {owner === login ? null : <Text style={{color: theme.muted}}>{`${owner}/`}</Text>}
          {repository.name}
        </Text>
        <View style={styles.repoMeta}>
          {repository.language === undefined ? null : (
            <>
              <View style={[styles.languageDot, {backgroundColor: LANGUAGE_COLORS[repository.language] ?? theme.muted}]} />
              <Text style={[styles.repoMetaText, {color: theme.muted}]}>{repository.language}</Text>
            </>
          )}
          {meta.map(part => (
            <Text key={part} style={[styles.repoMetaText, {color: theme.muted}]}>{`${repository.language === undefined && part === meta[0] ? '' : '· '}${part}`}</Text>
          ))}
        </View>
      </View>
      <View style={styles.badges}>
        {repository.isPrivate ? <Badge label="Private" testID={`github-repo-private-${repository.name}`} /> : null}
        {onPhone ? <Badge accent label="On phone" testID={`github-repo-on-phone-${repository.name}`} /> : null}
      </View>
    </Pressable>
  );
}

function Badge({label, accent = false, testID}: Readonly<{label: string; accent?: boolean; testID: string}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <View style={[styles.badge, {borderColor: accent ? theme.accent : theme.border}]} testID={testID}>
      <Text style={[styles.badgeText, {color: accent ? theme.accent : theme.muted}]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {flexGrow: 1, paddingBottom: 24, paddingHorizontal: 14, paddingTop: 4},
  identity: {alignItems: 'center', flexDirection: 'row', gap: 14, marginTop: 6},
  avatarFrame: {alignItems: 'center', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, height: 64, justifyContent: 'center', overflow: 'hidden', width: 64},
  avatar: {height: 64, width: 64},
  avatarFallback: {fontFamily: UI_FONT_FAMILY, fontSize: 22, fontWeight: '700', letterSpacing: -0.6},
  identityText: {flex: 1, minWidth: 0},
  name: {fontFamily: UI_FONT_FAMILY, fontSize: 19, fontWeight: '700', letterSpacing: -0.3},
  login: {fontFamily: MONO_FONT_FAMILY, fontSize: 13, marginTop: 3},
  bio: {fontFamily: UI_FONT_FAMILY, fontSize: 13, lineHeight: 19, marginTop: 12},
  stats: {alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10},
  stat: {fontFamily: UI_FONT_FAMILY, fontSize: 12.5},
  statValue: {fontWeight: '700'},
  statDot: {fontFamily: UI_FONT_FAMILY, fontSize: 12.5},
  card: {borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, marginTop: 18, paddingHorizontal: 14, paddingVertical: 14},
  cardTitle: {fontFamily: UI_FONT_FAMILY, fontSize: 13.5, fontWeight: '600'},
  graph: {marginTop: 10, minHeight: 40},
  monthRow: {position: 'relative'},
  month: {fontFamily: UI_FONT_FAMILY, fontSize: 9.5, position: 'absolute', top: 0},
  weeks: {flexDirection: 'row', gap: GRAPH_GAP},
  legend: {alignItems: 'center', alignSelf: 'flex-end', flexDirection: 'row', gap: 3, marginTop: 8},
  legendText: {fontFamily: UI_FONT_FAMILY, fontSize: 10, marginHorizontal: 3},
  legendCell: {borderRadius: 2, height: 9, width: 9},
  section: {marginTop: 20},
  sectionCaption: {fontFamily: UI_FONT_FAMILY, fontSize: 10.5, fontWeight: '600', letterSpacing: 0.75, marginBottom: 8, marginLeft: 4},
  repoCard: {borderRadius: 13, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden'},
  repo: {alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 58, paddingHorizontal: 14, paddingVertical: 10},
  repoText: {flex: 1, minWidth: 0},
  repoName: {fontFamily: UI_FONT_FAMILY, fontSize: 14, fontWeight: '600'},
  repoMeta: {alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4},
  repoMetaText: {fontFamily: UI_FONT_FAMILY, fontSize: 11.5},
  languageDot: {borderRadius: 4, height: 8, width: 8},
  badges: {alignItems: 'flex-end', gap: 4},
  badge: {borderRadius: 6, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 1},
  badgeText: {fontFamily: UI_FONT_FAMILY, fontSize: 10, fontWeight: '700'},
  hint: {fontFamily: UI_FONT_FAMILY, fontSize: 11.5, marginLeft: 4, marginTop: 8},
  retry: {marginTop: 10},
  footer: {flexGrow: 1, justifyContent: 'flex-end', marginTop: 28},
  errorWrap: {marginBottom: 12},
});
