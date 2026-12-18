import React from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {WidgetSurface} from '../desktop/MacSystemWidgets';
import {useTheme} from '../desktop/ThemeContext';
import {WallpaperBackdrop} from '../desktop/WallpaperBackdrop';
import {ScreenShell} from '../screen/ScreenShell';
import {PINNED_ROOTFS_URL} from '../terminal/distroContract';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {HORUS_WORDMARK_FONT_FAMILY, MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

export type LoadingScreenProps = Readonly<{
  status: 'checking' | 'installing' | 'error';
  detail?: string;
  onRetry: () => void;
  /** Picks a rootfs archive the user downloaded in a browser. */
  onImport?: () => void;
  onDebugTerminal?: () => void;
}>;

// Errors where fetching the archive by hand can get the user unstuck.
const MANUAL_DOWNLOAD_ERRORS = new Set([
  'download_failed',
  'import_failed',
  'import_cancelled',
  'digest_mismatch',
]);

/**
 * Boot screen shown while Horus checks the local Linux runtime, prepares a
 * missing rootfs, or recovers from a startup error.
 *
 * In the fast `checking` state it aligns with the native Android splash (pure
 * theme background + centered untinted Horus mark with zero fade-in delay) so
 * cold launch feels like a single uninterrupted transition.
 */
export function LoadingScreen({
  status,
  detail,
  onRetry,
  onImport,
  onDebugTerminal,
}: LoadingScreenProps): React.JSX.Element {
  const theme = useTheme();

  if (status === 'checking') {
    return (
      <ScreenShell backgroundColor={theme.background} testID="loading-screen">
        <View style={styles.splashRoot}>
          <View style={styles.splashCenter}>
            <Image
              accessibilityLabel="Horus eye logo"
              fadeDuration={0}
              resizeMode="contain"
              source={require('../terminal/horus.png')}
              style={styles.splashMark}
              testID="loading-logo"
            />
          </View>
          <View accessibilityLiveRegion="polite" style={styles.splashFooter}>
            <Text style={[styles.splashWordmark, {color: theme.ink}]} testID="loading-wordmark">
              HORUS
            </Text>
            <View style={styles.splashStatusRow}>
              <ActivityIndicator color={theme.accent} size="small" style={styles.smallSpinner} />
              <Text style={[styles.splashStatus, {color: theme.muted}]} testID="loading-status">
                Starting…
              </Text>
            </View>
            {onDebugTerminal !== undefined ? (
              <HorusButton
                compact
                label="Open debug terminal"
                onPress={onDebugTerminal}
                style={styles.debugQuiet}
                testID="loading-debug-terminal"
                variant="quiet"
              />
            ) : null}
          </View>
        </View>
      </ScreenShell>
    );
  }

  const isError = status === 'error';
  const showManualDownload =
    isError &&
    onImport !== undefined &&
    detail !== undefined &&
    MANUAL_DOWNLOAD_ERRORS.has(detail);

  const errorTitle = showManualDownload
    ? detail === 'import_failed' || detail === 'digest_mismatch'
      ? 'Wrong Linux archive'
      : 'Couldn’t download Linux'
    : 'Linux couldn’t start';

  const errorBody = showManualDownload
    ? detail === 'import_failed' || detail === 'digest_mismatch'
      ? 'That file didn’t match the expected SHA-256 checksum. Download it again from the link below and import it.'
      : 'Download the Alpine archive in your browser, then import the file here. Horus verifies its SHA-256 before installing.'
    : 'Horus couldn’t prepare the local Linux runtime yet.';

  return (
    <WallpaperBackdrop blurred>
      <ScreenShell backgroundColor="transparent" testID="loading-screen">
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.container}>
            <View style={styles.brandHeader} testID="loading-brand">
              <Image
                accessibilityLabel="Horus eye logo"
                fadeDuration={0}
                resizeMode="contain"
                source={require('../terminal/horus.png')}
                style={styles.headerMark}
                testID="loading-logo"
              />
              <Text style={[styles.headerWordmark, {color: theme.ink}]} testID="loading-wordmark">
                HORUS
              </Text>
            </View>

            <WidgetSurface style={styles.card}>
              {isError ? (
                <View accessibilityLiveRegion="polite">
                  <Notice
                    body={errorBody}
                    title={errorTitle}
                    tone={showManualDownload ? 'warning' : 'danger'}
                  />
                  <View style={[styles.codePill, {backgroundColor: theme.inset, borderColor: theme.borderSoft}]}>
                    <View
                      style={[
                        styles.statusDot,
                        {backgroundColor: showManualDownload ? theme.warning : theme.danger},
                      ]}
                    />
                    <Text
                      selectable
                      style={[
                        styles.codeText,
                        {color: showManualDownload ? theme.warning : theme.danger},
                      ]}
                      testID="loading-status">
                      {`runtime=${detail ?? 'unavailable'}`}
                    </Text>
                  </View>

                  <HorusButton
                    label="Try again"
                    onPress={onRetry}
                    style={styles.primaryAction}
                    testID="loading-retry"
                    variant="primary"
                  />

                  {showManualDownload ? (
                    <View
                      style={[styles.manualSection, {borderTopColor: theme.borderSoft}]}
                      testID="loading-manual-download">
                      <Text style={[styles.sectionLabel, {color: theme.subdued}]}>
                        OR IMPORT A DOWNLOADED FILE
                      </Text>
                      <Text
                        selectable
                        style={[
                          styles.urlBox,
                          {
                            backgroundColor: theme.inset,
                            borderColor: theme.borderSoft,
                            color: theme.ink,
                          },
                        ]}
                        testID="loading-rootfs-url">
                        {PINNED_ROOTFS_URL}
                      </Text>
                      <View style={styles.secondaryRow}>
                        <HorusButton
                          label="Open link ↗"
                          onPress={() => {
                            void Linking.openURL(PINNED_ROOTFS_URL).catch(() => undefined);
                          }}
                          style={styles.flexButton}
                          testID="loading-open-rootfs-url"
                          variant="secondary"
                        />
                        <HorusButton
                          label="Choose file"
                          onPress={onImport}
                          style={styles.flexButton}
                          testID="loading-import-rootfs"
                          variant="secondary"
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View accessibilityLiveRegion="polite">
                  <Text style={[styles.eyebrow, {color: theme.accent}]}>RUNTIME SETUP</Text>
                  <Text style={[styles.title, {color: theme.ink}]}>Preparing Linux</Text>
                  <Text style={[styles.body, {color: theme.muted}]}>
                    Setting up the local Alpine environment. This can take a few minutes.
                  </Text>
                  <View style={[styles.statusBar, {borderTopColor: theme.borderSoft}]}>
                    <ActivityIndicator color={theme.accent} size="small" />
                    <Text style={[styles.statusLabel, {color: theme.ink}]} testID="loading-status">
                      Preparing Alpine…
                    </Text>
                  </View>
                </View>
              )}

              {onDebugTerminal !== undefined ? (
                <HorusButton
                  compact
                  label="Open debug terminal"
                  onPress={onDebugTerminal}
                  style={styles.cardDebugButton}
                  testID="loading-debug-terminal"
                  variant="quiet"
                />
              ) : null}
            </WidgetSurface>
          </View>
        </ScrollView>
      </ScreenShell>
    </WallpaperBackdrop>
  );
}

const styles = StyleSheet.create({
  // Fast cold-launch state — mirrors Android's native splash screen seamlessly.
  splashRoot: {
    flex: 1,
    paddingHorizontal: 24,
  },
  splashCenter: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  splashMark: {
    height: 152,
    width: 152,
  },
  splashFooter: {
    alignItems: 'center',
    paddingBottom: 32,
  },
  splashWordmark: {
    fontFamily: HORUS_WORDMARK_FONT_FAMILY,
    fontSize: 15,
    includeFontPadding: false,
    letterSpacing: 3.4,
    opacity: 0.9,
  },
  splashStatusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  smallSpinner: {
    transform: [{scale: 0.78}],
  },
  splashStatus: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11.5,
  },
  debugQuiet: {
    marginTop: 10,
  },
  // Installing / error states
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  container: {
    alignSelf: 'center',
    maxWidth: 420,
    width: '100%',
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 22,
  },
  headerMark: {
    height: 84,
    width: 84,
  },
  headerWordmark: {
    fontFamily: HORUS_WORDMARK_FONT_FAMILY,
    fontSize: 22,
    includeFontPadding: false,
    letterSpacing: 3,
    marginTop: 8,
  },
  card: {
    padding: 16,
  },
  eyebrow: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  title: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.2,
    marginTop: 6,
  },
  body: {
    fontFamily: UI_FONT_FAMILY,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 6,
  },
  statusBar: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    paddingTop: 14,
  },
  statusLabel: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 12,
    fontWeight: '600',
  },
  codePill: {
    alignItems: 'center',
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  statusDot: {
    borderRadius: 3.5,
    height: 7,
    width: 7,
  },
  codeText: {
    flex: 1,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '600',
  },
  primaryAction: {
    borderRadius: 11,
    marginTop: 14,
    minHeight: 46,
    width: '100%',
  },
  manualSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 16,
    paddingTop: 14,
  },
  sectionLabel: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    marginBottom: 8,
  },
  urlBox: {
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    lineHeight: 16,
    padding: 10,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  flexButton: {
    flex: 1,
    minHeight: 42,
  },
  cardDebugButton: {
    alignSelf: 'center',
    marginTop: 10,
  },
});
