import React from 'react';
import {AccessibilityInfo, StyleSheet, Text, View} from 'react-native';
import {WindowTrafficDots} from '../desktop/MacSystemWidgets';
import {useTheme} from '../desktop/ThemeContext';
import {HarnessMark} from '../terminal/harnessLogos';
import {InteractivePressable as Pressable} from './InteractivePressable';
import {MONO_FONT_FAMILY, UI_FONT_FAMILY} from './typography';

type DemoScene = Readonly<{
  toolchain: 'claude' | 'codex' | 'opencode';
  name: string;
  handle: string;
  prompt: string;
  lines: readonly string[];
}>;

const SCENES: readonly DemoScene[] = [
  {
    toolchain: 'claude',
    name: 'Claude Code',
    handle: 'claude',
    prompt: 'fix the failing login test',
    lines: ['● Read src/auth.ts', '● Edit src/auth.ts  +4 −1', '✓ 12 tests passed'],
  },
  {
    toolchain: 'codex',
    name: 'Codex',
    handle: 'codex',
    prompt: 'add dark mode to settings',
    lines: ['• Searched for theme', '• Updated 3 files', '✓ Build succeeded'],
  },
  {
    toolchain: 'opencode',
    name: 'OpenCode',
    handle: 'opencode',
    prompt: 'explain this repo',
    lines: ['• Read README.md', '• Mapped 48 files', '✓ Here’s the overview'],
  },
];

const TYPE_MS = 42;
const LINE_MS = 520;
const HOLD_MS = 2100;

type DemoState = Readonly<{scene: number; typed: number; lines: number}>;

function nextState({scene, typed, lines}: DemoState): [DemoState, number] {
  const current = SCENES[scene];
  if (typed < current.prompt.length) return [{scene, typed: typed + 1, lines}, TYPE_MS];
  if (lines < current.lines.length) return [{scene, typed, lines: lines + 1}, LINE_MS];
  return [{scene: (scene + 1) % SCENES.length, typed: 0, lines: 0}, HOLD_MS];
}

/**
 * Interactive floating terminal window showcasing Horus's built-in coding
 * agents. Auto-cycles through Claude Code, Codex, and OpenCode, and lets
 * the user tap any agent pill below to switch immediately.
 */
export function WelcomeDemo(): React.JSX.Element {
  const theme = useTheme();
  const [state, setState] = React.useState<DemoState>({scene: 0, typed: 0, lines: 0});
  const [reduceMotion, setReduceMotion] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => {
        if (mounted) setReduceMotion(value);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  React.useEffect(() => {
    if (reduceMotion) return undefined;
    const [, delay] = nextState(state);
    const timer = setTimeout(() => setState(current => nextState(current)[0]), delay);
    return () => clearTimeout(timer);
  }, [reduceMotion, state]);

  const selectScene = React.useCallback((index: number) => {
    setState({scene: index, typed: 0, lines: 0});
  }, []);

  const scene = SCENES[state.scene];
  const typed = reduceMotion ? scene.prompt.length : state.typed;
  const lines = reduceMotion ? scene.lines.length : state.lines;
  const typing = typed < scene.prompt.length || lines === 0;

  return (
    <View testID="welcome-demo">
      <View
        accessible
        accessibilityLabel={`${scene.name} running in a Horus terminal window`}
        style={[
          styles.window,
          {
            backgroundColor: theme.windowBg,
            borderColor: theme.border,
          },
        ]}>
        <View
          style={[
            styles.titleBar,
            {
              backgroundColor: theme.surfaceStrong,
              borderBottomColor: theme.borderSoft,
            },
          ]}>
          <WindowTrafficDots />
          <Text numberOfLines={1} style={[styles.titleText, {color: theme.muted}]}>
            {`${scene.handle}  ·  ~/projects/app`}
          </Text>
          <View style={[styles.liveDot, {backgroundColor: theme.accent}]} />
        </View>
        <View style={[styles.body, {backgroundColor: theme.terminalBg}]}>
          <Text style={[styles.prompt, {color: theme.ink}]} testID="welcome-demo-prompt">
            <Text style={{color: theme.accent}}>{'❯ '}</Text>
            {scene.prompt.slice(0, typed)}
            {typing ? <Text style={{color: theme.accent}}>▌</Text> : null}
          </Text>
          {scene.lines.map((line, index) => (
            <Text
              key={line}
              numberOfLines={1}
              style={[
                styles.line,
                {color: line.startsWith('✓') ? theme.accent : theme.muted},
                index >= lines && styles.hidden,
              ]}>
              {line}
            </Text>
          ))}
        </View>
      </View>

      <View accessibilityRole="tablist" style={styles.agents}>
        {SCENES.map((item, index) => {
          const active = index === state.scene;
          return (
            <Pressable
              key={item.toolchain}
              accessibilityLabel={`Preview ${item.name}`}
              accessibilityRole="tab"
              accessibilityState={{selected: active}}
              onPress={() => selectScene(index)}
              style={[
                styles.agent,
                {
                  backgroundColor: active ? theme.surfaceStrong : theme.surface,
                  borderColor: active ? theme.accent : theme.borderSoft,
                },
                !active && styles.agentIdle,
              ]}
              testID={`welcome-demo-agent-${item.toolchain}`}>
              <HarnessMark size={18} toolchain={item.toolchain} />
              <Text
                numberOfLines={1}
                style={[
                  styles.agentName,
                  {color: active ? theme.ink : theme.muted},
                  active && styles.agentNameActive,
                ]}>
                {item.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  window: {
    borderRadius: 14,
    borderWidth: 1,
    boxShadow: '0 10px 26px rgba(0, 0, 0, 0.36)',
    overflow: 'hidden',
  },
  titleBar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    height: 32,
    paddingHorizontal: 12,
  },
  titleText: {
    flex: 1,
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 10.5,
    textAlign: 'center',
  },
  liveDot: {
    borderRadius: 3,
    height: 6,
    opacity: 0.9,
    width: 6,
  },
  body: {
    minHeight: 112,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  prompt: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 12,
    lineHeight: 20,
    marginBottom: 4,
  },
  line: {
    fontFamily: MONO_FONT_FAMILY,
    fontSize: 11,
    lineHeight: 20,
  },
  hidden: {
    opacity: 0,
  },
  agents: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  agent: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    justifyContent: 'center',
    minHeight: 38,
    paddingHorizontal: 8,
    paddingVertical: 7,
  },
  agentIdle: {
    opacity: 0.72,
  },
  agentName: {
    flexShrink: 1,
    fontFamily: UI_FONT_FAMILY,
    fontSize: 11,
    fontWeight: '500',
  },
  agentNameActive: {
    fontWeight: '700',
  },
});
