import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useTheme} from '../desktop/ThemeContext';
import {
  ALPINE_MIRRORS,
  NPM_REGISTRIES,
  readDownloadSources,
  writeDownloadSources,
  type DownloadSources,
  type DownloadSourcesResult,
  type MirrorOption,
} from '../terminal/downloadSources';
import {HorusButton} from './controls/HorusButton';
import {Notice} from './controls/Notice';
import {MirrorPicker} from './MirrorPicker';
import {SettingsRow, SettingsSection} from './SettingsList';

type DownloadSourcesPanelProps = Readonly<{
  read?: () => Promise<DownloadSourcesResult>;
  write?: (sources: DownloadSources) => Promise<DownloadSourcesResult>;
}>;

type SourceKey = keyof DownloadSources;

function sourceLabel(options: readonly MirrorOption[], url: string | undefined): string {
  const option = options.find(item => item.url === url);
  if (option !== undefined) return `${option.label} · ${option.region}`;
  return url?.replace(/^https:\/\//, '') ?? '';
}

/** Mirrors for networks that cannot reach Alpine's or npm's servers. */
export function DownloadSourcesPanel({
  read = readDownloadSources,
  write = writeDownloadSources,
}: DownloadSourcesPanelProps): React.JSX.Element {
  const theme = useTheme();
  const [sources, setSources] = React.useState<DownloadSources | undefined>();
  const [open, setOpen] = React.useState<SourceKey | undefined>();
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState(false);
  const mountedRef = React.useRef(true);

  const refresh = React.useCallback(() => {
    setError(false);
    read()
      .then(result => {
        if (!mountedRef.current) return;
        if (result.kind === 'success') setSources(result.sources);
        else setError(true);
      })
      .catch(() => {
        if (mountedRef.current) setError(true);
      });
  }, [read]);

  React.useEffect(() => {
    mountedRef.current = true;
    refresh();
    return () => {
      mountedRef.current = false;
    };
  }, [refresh]);

  const choose = (key: SourceKey, url: string | undefined) => {
    if (sources === undefined || saving) return;
    setSaving(true);
    setError(false);
    write({...sources, [key]: url})
      .then(result => {
        if (!mountedRef.current) return;
        if (result.kind === 'success') setSources(result.sources);
        else setError(true);
        setSaving(false);
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setError(true);
        setSaving(false);
      });
  };

  const row = (
    key: SourceKey,
    label: string,
    options: readonly MirrorOption[],
    placeholder: string,
  ) => {
    const isOpen = open === key;
    return (
      <SettingsRow
        accessibilityLabel={`${label} download source`}
        below={
          isOpen && sources !== undefined ? (
            <View style={styles.picker}>
              <MirrorPicker
                disabled={saving}
                onSelect={url => choose(key, url)}
                options={options}
                placeholder={placeholder}
                testID={`settings-${key}`}
                value={sources[key]}
              />
            </View>
          ) : undefined
        }
        detail={sources === undefined ? (error ? 'Unavailable' : 'Loading…') : sourceLabel(options, sources[key])}
        label={label}
        onPress={() => setOpen(current => (current === key ? undefined : key))}
        right={(
          <View style={styles.chevronWrap}>
            {/* Drawn chevron: UI font has no crisp ▾/▴ glyph. */}
            <View
              style={[
                styles.chevron,
                {borderColor: theme.muted},
                isOpen ? styles.chevronOpen : styles.chevronClosed,
              ]}
            />
          </View>
        )}
        testID={`settings-${key}-row`}
      />
    );
  };

  return (
    <SettingsSection
      footer={
        error ? (
          <Notice
            actions={(
              <HorusButton
                disabled={saving}
                label="Retry"
                onPress={refresh}
                testID="settings-downloads-retry"
                variant="secondary"
              />
            )}
            body="Could not update the download source. Try again."
            style={styles.notice}
            testID="settings-downloads-error"
            title="Download sources unavailable"
            tone="danger"
          />
        ) : (
          'Mirrors are copies of the official servers, for networks that can’t reach them. Debian always uses deb.debian.org, and Claude Code always downloads from Anthropic.'
        )
      }
      title="MIRRORS">
      {row('alpineMirror', 'Alpine packages', ALPINE_MIRRORS, 'https://mirror.example/alpine')}
      {row('npmRegistry', 'npm packages', NPM_REGISTRIES, 'https://registry.example.com')}
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  picker: {marginTop: 8},
  notice: {marginTop: 12},
  chevronWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
    minHeight: 32,
    width: 24,
  },
  chevron: {
    borderBottomWidth: 2,
    borderRightWidth: 2,
    height: 8,
    width: 8,
  },
  chevronClosed: {
    marginTop: -3,
    transform: [{rotate: '45deg'}],
  },
  chevronOpen: {
    marginTop: 3,
    transform: [{rotate: '-135deg'}],
  },
});
