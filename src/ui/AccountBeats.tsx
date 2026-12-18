import React from 'react';
import {
  Animated,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {AVATAR_IDS, type AvatarId} from '../profile/profileStore';
import {MIN_PASSWORD_LENGTH, type AccountDraftState} from './AccountForm';
import {InteractivePressable} from './InteractivePressable';
import {AVATAR_LABELS, ProfileAvatar} from './ProfileAvatar';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

/** New-user setup in two halves: seal + name, then the password. */
export type AccountBeat = 'name' | 'password';

const USERNAME_LIMIT = 32;
const FULL_SEAL = 118;
const MIN_SEAL = 44;
// Neighbours show at 56 dp next to the 118 dp centre seal.
const NEIGHBOUR_SCALE = 56 / FULL_SEAL;
const NEIGHBOUR_OPACITY = 0.38;
const SEAL_RING = 6;
const STAGE_PADDING = 24;
// The chosen name under the seal on the password beat.
const IDENTITY_NAME_HEIGHT = 34;

/** True while the soft keyboard is up, so the sheets can drop their secondary lines. */
export function useKeyboardVisible(): boolean {
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setVisible(true));
    const hide = Keyboard.addListener(hideEvent, () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

type AccountBeatsProps = Readonly<{
  draft: AccountDraftState;
  distroName: string;
  beat: AccountBeat;
  onBeatChange: (beat: AccountBeat) => void;
  /** Runs once the username still checks out; the caller validates the whole draft. */
  onSubmit: () => void;
  submitLabel?: string;
  submitTestID?: string;
}>;

/**
 * First Boot's "Create your user" and Add User share this: beat 'name' is a
 * seal carousel (swipe or step with the edge arrows) over the backdrop with a bottom sheet for the
 * username; beat 'password' keeps the chosen seal and name above and asks for the
 * password. The caller owns `beat` so hardware Back can step from the
 * password back to the name. Fills its parent and never scrolls: the stage
 * above the sheet gives up its space when the keyboard opens.
 */
export function AccountBeats({
  draft,
  distroName,
  beat,
  onBeatChange,
  onSubmit,
  submitLabel = 'Continue',
  submitTestID = 'profile-continue',
}: AccountBeatsProps): React.JSX.Element {
  const keyboardVisible = useKeyboardVisible();
  const window = useWindowDimensions();
  const [stage, setStage] = React.useState<Readonly<{width: number; height: number}> | null>(null);
  // Only a Next press moves focus on; returning to the password beat later does not pop the keyboard.
  const [focusPassword, setFocusPassword] = React.useState(false);

  const onStageLayout = React.useCallback((event: LayoutChangeEvent) => {
    const {width, height} = event.nativeEvent.layout;
    setStage(current =>
      current !== null && current.width === width && current.height === height ? current : {width, height},
    );
  }, []);

  const next = React.useCallback(() => {
    if (!draft.validateUsername()) return;
    setFocusPassword(true);
    onBeatChange('password');
  }, [draft, onBeatChange]);

  const back = React.useCallback(() => {
    draft.clearError();
    setFocusPassword(false);
    onBeatChange('name');
  }, [draft, onBeatChange]);

  const submit = React.useCallback(() => {
    if (!draft.validateUsername()) {
      onBeatChange('name');
      return;
    }
    onSubmit();
  }, [draft, onBeatChange, onSubmit]);

  return (
    <View style={styles.root}>
      <View onLayout={onStageLayout} style={styles.stage} testID="account-stage">
        {beat === 'name' ? (
          <SealCarousel
            height={stage?.height ?? Number.POSITIVE_INFINITY}
            onChange={draft.setAvatar}
            value={draft.avatar}
            width={stage?.width ?? window.width}
          />
        ) : (
          <IdentitySeal
            avatar={draft.avatar}
            height={stage?.height ?? Number.POSITIVE_INFINITY}
            onPress={back}
            username={draft.username}
          />
        )}
      </View>
      <BeatSheet compact={keyboardVisible}>
        {beat === 'name' ? (
          <NameSheet compact={keyboardVisible} distroName={distroName} draft={draft} onNext={next} />
        ) : (
          <PasswordSheet
            autoFocus={focusPassword}
            compact={keyboardVisible}
            draft={draft}
            onBack={back}
            onSubmit={submit}
            submitLabel={submitLabel}
            submitTestID={submitTestID}
          />
        )}
      </BeatSheet>
    </View>
  );
}

type SealCarouselProps = Readonly<{
  value: AvatarId;
  onChange: (avatar: AvatarId) => void;
  width: number;
  height: number;
}>;

/** Every seal in a paging row: the chosen one large in the centre, its neighbours peeking. */
export function SealCarousel({value, onChange, width, height}: SealCarouselProps): React.JSX.Element | null {
  const sealSize = Math.min(FULL_SEAL, Math.floor(height - STAGE_PADDING - SEAL_RING * 2));
  const tooSmall = sealSize < MIN_SEAL;
  const interval = Math.round(sealSize * 0.88);
  const index = Math.max(0, AVATAR_IDS.indexOf(value));
  const scrollRef = React.useRef<ScrollViewInstance | null>(null);
  const scrollX = React.useRef(new Animated.Value(index * interval)).current;
  // Follow the swipe live only while a finger drives it; a tap scrolls past seals it did not pick.
  const followRef = React.useRef(false);
  const valueRef = React.useRef(value);
  valueRef.current = value;

  // Keep the chosen seal centred when the size changes (keyboard, rotation, remount).
  React.useEffect(() => {
    if (tooSmall) return;
    scrollRef.current?.scrollTo?.({animated: false, x: AVATAR_IDS.indexOf(valueRef.current) * interval});
  }, [interval, tooSmall, width]);

  const commit = React.useCallback(
    (x: number) => {
      const next = AVATAR_IDS[Math.max(0, Math.min(AVATAR_IDS.length - 1, Math.round(x / interval)))];
      if (next !== undefined && next !== valueRef.current) onChange(next);
    },
    [interval, onChange],
  );

  const onScroll = React.useMemo(
    () =>
      Animated.event([{nativeEvent: {contentOffset: {x: scrollX}}}], {
        listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
          if (followRef.current) commit(event.nativeEvent.contentOffset.x);
        },
        useNativeDriver: true,
      }),
    [commit, scrollX],
  );

  const pick = (id: AvatarId) => {
    followRef.current = false;
    onChange(id);
    scrollRef.current?.scrollTo?.({animated: true, x: AVATAR_IDS.indexOf(id) * interval});
  };

  if (tooSmall) return null;
  const sidePadding = Math.max(0, (width - interval) / 2);

  return (
    <View style={styles.carousel}>
      <Animated.ScrollView
        accessibilityLabel="Seal"
        accessibilityRole="radiogroup"
        contentContainerStyle={{paddingHorizontal: sidePadding}}
        contentOffset={{x: index * interval, y: 0}}
        decelerationRate="fast"
        horizontal
        keyboardShouldPersistTaps="handled"
        onMomentumScrollEnd={event => {
          commit(event.nativeEvent.contentOffset.x);
          followRef.current = false;
        }}
        onScroll={onScroll}
        onScrollBeginDrag={() => {
          followRef.current = true;
        }}
        ref={scrollRef}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        style={[styles.carouselScroll, {height: sealSize + SEAL_RING * 2}]}
        testID="account-avatars">
        {AVATAR_IDS.map((id, position) => {
          const selected = id === value;
          const inputRange = [(position - 1) * interval, position * interval, (position + 1) * interval];
          return (
            <Pressable
              key={id}
              accessibilityLabel={AVATAR_LABELS[id]}
              accessibilityRole="radio"
              accessibilityState={{checked: selected}}
              onPress={() => pick(id)}
              style={[styles.carouselItem, {width: interval}]}
              testID={`account-avatar-${id}${selected ? '-selected' : ''}`}>
              <Animated.View
                style={{
                  opacity: scrollX.interpolate({
                    extrapolate: 'clamp',
                    inputRange,
                    outputRange: [NEIGHBOUR_OPACITY, 1, NEIGHBOUR_OPACITY],
                  }),
                  transform: [
                    {
                      scale: scrollX.interpolate({
                        extrapolate: 'clamp',
                        inputRange,
                        outputRange: [NEIGHBOUR_SCALE, 1, NEIGHBOUR_SCALE],
                      }),
                    },
                  ],
                }}>
                <View style={styles.sealRing}>
                  <ProfileAvatar avatar={id} size={sealSize} />
                </View>
              </Animated.View>
            </Pressable>
          );
        })}
      </Animated.ScrollView>
      <SealArrow direction="previous" disabled={index === 0} onPress={() => pick(AVATAR_IDS[index - 1])} />
      <SealArrow direction="next" disabled={index === AVATAR_IDS.length - 1} onPress={() => pick(AVATAR_IDS[index + 1])} />
    </View>
  );
}

/** A chevron at the carousel's edge: shows the seals scroll sideways, and steps one seal per tap. */
function SealArrow({
  direction,
  disabled,
  onPress,
}: Readonly<{direction: 'previous' | 'next'; disabled: boolean; onPress: () => void}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={direction === 'previous' ? 'Previous seal' : 'Next seal'}
      accessibilityRole="button"
      accessibilityState={{disabled}}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={[
        styles.sealArrow,
        direction === 'previous' ? styles.sealArrowPrevious : styles.sealArrowNext,
        {backgroundColor: theme.surfaceStrong, borderColor: theme.border, opacity: disabled ? 0.3 : 1},
      ]}
      testID={`account-seal-${direction}`}>
      <Text style={[styles.sealArrowGlyph, {color: theme.accent}]}>{direction === 'previous' ? '‹' : '›'}</Text>
    </Pressable>
  );
}

/**
 * The chosen seal at the carousel's size with the name under it, above the
 * password sheet. Tapping it goes back to change them. The name goes first
 * when the keyboard takes the room, then the seal.
 */
function IdentitySeal({
  avatar,
  username,
  height,
  onPress,
}: Readonly<{avatar: AvatarId; username: string; height: number; onPress: () => void}>): React.JSX.Element | null {
  const theme = useTheme();
  const room = height - STAGE_PADDING - SEAL_RING * 2;
  const showName = room - IDENTITY_NAME_HEIGHT >= MIN_SEAL;
  const sealSize = Math.min(FULL_SEAL, Math.floor(room - (showName ? IDENTITY_NAME_HEIGHT : 0)));
  if (sealSize < MIN_SEAL) return null;
  return (
    <InteractivePressable
      accessibilityHint="Goes back to change the seal or username"
      accessibilityLabel={`${username}, ${AVATAR_LABELS[avatar]} seal`}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.identity}
      testID="account-identity-chip">
      <View style={styles.sealRing}>
        <ProfileAvatar avatar={avatar} size={sealSize} />
      </View>
      {showName ? (
        <Text numberOfLines={1} style={[styles.identityName, {color: theme.ink}]} testID="account-identity-name">
          {username}
        </Text>
      ) : null}
    </InteractivePressable>
  );
}

function BeatSheet({compact, children}: Readonly<{compact: boolean; children: React.ReactNode}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.sheet,
        compact && styles.sheetCompact,
        {backgroundColor: theme.surfaceStrong, borderTopColor: theme.border},
      ]}>
      <View style={styles.sheetInner}>
        {compact ? null : <View style={[styles.grab, {backgroundColor: theme.borderSolid}]} />}
        {children}
      </View>
    </View>
  );
}

function SheetHeading({title, detail, compact}: Readonly<{title: string; detail?: string; compact: boolean}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <>
      <Text accessibilityRole="header" style={[styles.question, {color: theme.ink}]}>
        {title}
      </Text>
      {compact || detail === undefined ? null : <Text style={[styles.questionDetail, {color: theme.muted}]}>{detail}</Text>}
    </>
  );
}

function NameSheet({
  draft,
  distroName,
  compact,
  onNext,
}: Readonly<{draft: AccountDraftState; distroName: string; compact: boolean; onNext: () => void}>): React.JSX.Element {
  const theme = useTheme();
  const [focused, setFocused] = React.useState(false);
  // A submitted error wins; otherwise flag a bad name as it is typed, but not an empty field.
  const problem = draft.error ?? (draft.username.length > 0 ? draft.usernameIssue : undefined);
  const ready = draft.usernameIssue === undefined;

  return (
    <>
      <SheetHeading compact={compact} title="What should we call you?" />
      <View
        style={[
          styles.secretRow,
          styles.secretRowFirst,
          {
            backgroundColor: theme.inset,
            borderColor: problem !== undefined ? theme.danger : focused ? theme.accent : theme.borderSoft,
            borderWidth: problem !== undefined || focused ? 1.5 : 1,
          },
        ]}>
        <Text style={[styles.secretLabel, {color: theme.subdued}]}>LOGIN</Text>
        <TextInput
          accessibilityLabel="Username"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          importantForAutofill="no"
          maxLength={USERNAME_LIMIT}
          onBlur={() => setFocused(false)}
          onChangeText={draft.setUsername}
          onFocus={() => setFocused(true)}
          onSubmitEditing={onNext}
          placeholder="e.g. alex"
          placeholderTextColor={theme.subdued}
          returnKeyType="next"
          style={[styles.secretInput, styles.nameInput, {color: theme.ink}]}
          submitBehavior="submit"
          testID="account-username"
          value={draft.username}
        />
      </View>
      <View style={styles.hintRow}>
        {problem !== undefined ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.hintError, {color: theme.danger}]}
            testID="account-error">
            {problem}
          </Text>
        ) : (
          <Text numberOfLines={1} style={[styles.hint, styles.hintGrow, {color: theme.subdued}]} testID="account-home-hint">
            {`/home/${draft.username.length > 0 ? draft.username : '…'} · ${distroName}`}
          </Text>
        )}
        <Text
          accessibilityLabel={`${draft.username.length} of ${USERNAME_LIMIT} characters used`}
          style={[styles.hint, {color: theme.subdued}]}
          testID="account-username-count">
          {`${draft.username.length}/${USERNAME_LIMIT}`}
        </Text>
      </View>
      <BeatButton dimmed={!ready} label="Next" onPress={onNext} testID="account-next" />
    </>
  );
}

function PasswordSheet({
  draft,
  autoFocus,
  compact,
  onBack,
  onSubmit,
  submitLabel,
  submitTestID,
}: Readonly<{
  draft: AccountDraftState;
  autoFocus: boolean;
  compact: boolean;
  onBack: () => void;
  onSubmit: () => void;
  submitLabel: string;
  submitTestID: string;
}>): React.JSX.Element {
  const theme = useTheme();
  const confirmRef = React.useRef<React.ElementRef<typeof TextInput>>(null);
  const [focused, setFocused] = React.useState<'password' | 'confirm' | null>(null);
  const [showPasswords, setShowPasswords] = React.useState(false);
  const matches = draft.confirmation.length > 0 && draft.password === draft.confirmation;
  const mismatch = draft.confirmation.length > 0 && draft.password !== draft.confirmation;

  const rowStyle = (field: 'password' | 'confirm') => {
    const invalid = field === 'confirm' && mismatch;
    return {
      backgroundColor: theme.inset,
      borderColor: invalid ? theme.danger : focused === field ? theme.accent : theme.borderSoft,
      borderWidth: invalid || focused === field ? 1.5 : 1,
    };
  };

  return (
    <>
      <SheetHeading compact={compact} title="Lock it with a password" />
      <View style={[styles.secretRow, styles.secretRowFirst, rowStyle('password')]}>
        <Text style={[styles.secretLabel, {color: theme.subdued}]}>PASSWORD</Text>
        <TextInput
          accessibilityLabel="Create password"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          autoFocus={autoFocus}
          importantForAutofill="no"
          onBlur={() => setFocused(current => (current === 'password' ? null : current))}
          onChangeText={draft.setPassword}
          onFocus={() => setFocused('password')}
          onSubmitEditing={() => confirmRef.current?.focus()}
          placeholder={`${MIN_PASSWORD_LENGTH}+ characters`}
          placeholderTextColor={theme.subdued}
          returnKeyType="next"
          secureTextEntry={!showPasswords}
          style={[styles.secretInput, {color: theme.ink}]}
          submitBehavior="submit"
          testID="account-password"
          value={draft.password}
        />
        <Pressable
          accessibilityLabel={showPasswords ? 'Hide password' : 'Show password'}
          accessibilityRole="button"
          onPress={() => setShowPasswords(value => !value)}
          style={styles.secretAction}
          testID="account-password-toggle">
          <Text style={[styles.secretActionText, {color: theme.accent}]}>{showPasswords ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      <View style={[styles.secretRow, rowStyle('confirm')]}>
        <Text style={[styles.secretLabel, {color: theme.subdued}]}>CONFIRM</Text>
        <TextInput
          accessibilityLabel="Repeat password"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          importantForAutofill="no"
          onBlur={() => setFocused(current => (current === 'confirm' ? null : current))}
          onChangeText={draft.setConfirmation}
          onFocus={() => setFocused('confirm')}
          onSubmitEditing={onSubmit}
          placeholder="Repeat it"
          placeholderTextColor={theme.subdued}
          ref={confirmRef}
          returnKeyType="done"
          secureTextEntry={!showPasswords}
          style={[styles.secretInput, {color: theme.ink}]}
          testID="account-password-confirm"
          value={draft.confirmation}
        />
        {matches || mismatch ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.secretActionText, styles.matchText, {color: matches ? theme.accent : theme.danger}]}
            testID="account-password-match">
            {matches ? '✓ Matches' : 'Doesn’t match'}
          </Text>
        ) : null}
      </View>
      {draft.error !== undefined ? (
        <Text accessibilityLiveRegion="polite" style={[styles.hintError, styles.passwordNote, {color: theme.danger}]} testID="account-error">
          {draft.error}
        </Text>
      ) : (
        <Text style={[styles.hint, styles.passwordNote, {color: theme.subdued}]}>
          Stays on this phone. Can’t be recovered.
        </Text>
      )}
      <View style={styles.buttonRow}>
        <InteractivePressable
          accessibilityLabel="Back to seal and username"
          accessibilityRole="button"
          onPress={onBack}
          style={[styles.backButton, {borderColor: theme.border}]}
          testID="account-beat-back">
          <Text style={[styles.backGlyph, {color: theme.ink}]}>←</Text>
        </InteractivePressable>
        <BeatButton label={submitLabel} onPress={onSubmit} style={styles.buttonGrow} testID={submitTestID} />
      </View>
    </>
  );
}

/**
 * The sheet's primary verb. `dimmed` reads as not ready yet but stays
 * pressable, so a tap explains what is missing instead of doing nothing.
 */
function BeatButton({
  label,
  onPress,
  dimmed = false,
  style,
  testID,
}: Readonly<{label: string; onPress: () => void; dimmed?: boolean; style?: StyleProp<ViewStyle>; testID: string}>): React.JSX.Element {
  const theme = useTheme();
  return (
    <InteractivePressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.cta, {backgroundColor: theme.accent, opacity: dimmed ? 0.5 : 1}, style]}
      testID={testID}>
      <Text numberOfLines={1} style={[styles.ctaText, {color: theme.inset}]}>
        {`${label}  →`}
      </Text>
    </InteractivePressable>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  stage: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    minHeight: 0,
    overflow: 'hidden',
  },
  carousel: {alignItems: 'center', alignSelf: 'stretch'},
  carouselScroll: {alignSelf: 'stretch', flexGrow: 0, overflow: 'visible'},
  carouselItem: {alignItems: 'center', justifyContent: 'center'},
  sealRing: {padding: SEAL_RING},
  sealArrow: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    height: 36,
    justifyContent: 'center',
    marginTop: -18,
    position: 'absolute',
    top: '50%',
    width: 36,
  },
  sealArrowPrevious: {left: 10},
  sealArrowNext: {right: 10},
  sealArrowGlyph: {fontFamily: UI_FONT_FAMILY, fontSize: 24, fontWeight: '600', lineHeight: 28, marginTop: -2},
  identity: {alignItems: 'center', maxWidth: '86%'},
  identityName: {fontFamily: MONO_FONT_FAMILY, fontSize: 18, fontWeight: '700', marginTop: 10},
  sheet: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 16,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  sheetCompact: {paddingBottom: 12, paddingTop: 16},
  sheetInner: {alignSelf: 'center', maxWidth: 440, width: '100%'},
  grab: {alignSelf: 'center', borderRadius: 2, height: 4, marginBottom: 14, width: 36},
  question: {fontFamily: UI_FONT_FAMILY, fontSize: 19, fontWeight: '800', letterSpacing: -0.2, lineHeight: 24},
  questionDetail: {fontFamily: UI_FONT_FAMILY, fontSize: 12.5, lineHeight: 18, marginTop: 4},
  nameInput: {fontFamily: MONO_FONT_FAMILY, paddingRight: 14},
  hintRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    marginBottom: 12,
    marginHorizontal: 2,
    marginTop: 7,
  },
  hint: {fontFamily: MONO_FONT_FAMILY, fontSize: 12},
  hintGrow: {flex: 1},
  hintError: {flex: 1, fontFamily: UI_FONT_FAMILY, fontSize: 12, fontWeight: '500', lineHeight: 17},
  secretRow: {
    alignItems: 'center',
    borderRadius: 12,
    flexDirection: 'row',
    height: 48,
    marginTop: 10,
    paddingLeft: 14,
  },
  secretRowFirst: {marginTop: 14},
  secretLabel: {fontFamily: MONO_FONT_FAMILY, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, width: 84},
  secretInput: {flex: 1, fontFamily: UI_FONT_FAMILY, fontSize: 15, height: 48, paddingVertical: 0},
  secretAction: {alignItems: 'center', height: 48, justifyContent: 'center', minWidth: 56, paddingHorizontal: 14},
  secretActionText: {fontFamily: UI_FONT_FAMILY, fontSize: 12, fontWeight: '600'},
  matchText: {paddingHorizontal: 14},
  passwordNote: {marginBottom: 12, marginHorizontal: 2, marginTop: 7},
  buttonRow: {flexDirection: 'row', gap: 10},
  backButton: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    height: 50,
    justifyContent: 'center',
    width: 50,
  },
  backGlyph: {fontFamily: UI_FONT_FAMILY, fontSize: 18, fontWeight: '600'},
  buttonGrow: {flex: 1},
  cta: {alignItems: 'center', borderRadius: 14, height: 50, justifyContent: 'center', paddingHorizontal: 16},
  ctaText: {fontFamily: UI_FONT_FAMILY, fontSize: 15, fontWeight: '700'},
});
