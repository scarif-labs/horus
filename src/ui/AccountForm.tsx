import React from 'react';
import {StyleSheet, View} from 'react-native';
import {AVATAR_IDS, DEFAULT_AVATAR_ID, usernameProblem, type AvatarId} from '../profile/profileStore';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {AVATAR_LABELS, ProfileAvatar} from './ProfileAvatar';

export const MIN_PASSWORD_LENGTH = 4;

export type AccountDraft = Readonly<{username: string; avatar: AvatarId; password: string}>;

/** Form state for a new user, and the check that runs before it is used. */
export function useAccountDraft(existingUsernames: readonly string[] = []): Readonly<{
  avatar: AvatarId;
  setAvatar: (avatar: AvatarId) => void;
  username: string;
  setUsername: (username: string) => void;
  password: string;
  setPassword: (password: string) => void;
  confirmation: string;
  setConfirmation: (confirmation: string) => void;
  error: string | undefined;
  clearError: () => void;
  /** What is wrong with the username as typed, without showing it. */
  usernameIssue: string | undefined;
  /** Checks the username alone (the first half of the setup), showing what is wrong. */
  validateUsername: () => boolean;
  /** The finished user, or undefined after showing what is wrong. */
  validate: () => AccountDraft | undefined;
}> {
  const [avatar, setAvatar] = React.useState<AvatarId>(DEFAULT_AVATAR_ID);
  const [username, setUsernameRaw] = React.useState('');
  const [password, setPasswordRaw] = React.useState('');
  const [confirmation, setConfirmationRaw] = React.useState('');
  const [error, setError] = React.useState<string | undefined>();
  const clearError = React.useCallback(() => setError(undefined), []);
  // Linux logins are lowercase; fold as the user types instead of rejecting.
  // Editing a field retires the last submit's error; the live hints take over.
  const setUsername = React.useCallback((value: string) => {
    setUsernameRaw(value.toLowerCase().replace(/\s/g, ''));
    setError(undefined);
  }, []);
  const setPassword = React.useCallback((value: string) => {
    setPasswordRaw(value);
    setError(undefined);
  }, []);
  const setConfirmation = React.useCallback((value: string) => {
    setConfirmationRaw(value);
    setError(undefined);
  }, []);
  const usernameIssue = React.useMemo(
    () => usernameProblem(username) ?? (existingUsernames.includes(username) ? 'That username is already in use.' : undefined),
    [existingUsernames, username],
  );
  const validateUsername = React.useCallback((): boolean => {
    setError(usernameIssue);
    return usernameIssue === undefined;
  }, [usernameIssue]);
  const validate = React.useCallback((): AccountDraft | undefined => {
    if (usernameIssue !== undefined) {
      setError(usernameIssue);
      return undefined;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`);
      return undefined;
    }
    if (password !== confirmation) {
      setError('Passwords don’t match.');
      return undefined;
    }
    setError(undefined);
    return {username, avatar, password};
  }, [avatar, confirmation, password, username, usernameIssue]);
  return {
    avatar,
    setAvatar,
    username,
    setUsername,
    password,
    setPassword,
    confirmation,
    setConfirmation,
    error,
    clearError,
    usernameIssue,
    validateUsername,
    validate,
  };
}

export type AccountDraftState = ReturnType<typeof useAccountDraft>;

type AvatarPickerProps = Readonly<{
  value: AvatarId;
  onChange: (avatar: AvatarId) => void;
}>;

/** The fifteen seals as a 5×3 grid (Account screen). New users swipe a carousel instead (AccountBeats). */
export function AvatarPicker({value, onChange}: AvatarPickerProps): React.JSX.Element {
  return (
    <View accessibilityRole="radiogroup" style={styles.grid} testID="account-avatars">
      {AVATAR_IDS.map(id => {
        const selected = value === id;
        return (
          <Pressable
            key={id}
            accessibilityLabel={AVATAR_LABELS[id]}
            accessibilityRole="radio"
            accessibilityState={{checked: selected}}
            onPress={() => onChange(id)}
            style={[styles.cell, !selected && styles.cellDim]}
            testID={`account-avatar-${id}${selected ? '-selected' : ''}`}>
            <ProfileAvatar avatar={id} size={44} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Five across: 44 dp avatars with 5 dp around each, narrow enough for a 360 dp screen's card.
  grid: {alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6, width: 5 * 54},
  cell: {alignItems: 'center', justifyContent: 'center', padding: 5},
  // With no tile behind the seals, the chosen one is the one at full strength.
  cellDim: {opacity: 0.38},
});
