import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {TerminalControls, type TerminalControlsProps} from '../src/terminal/TerminalControls';

function props(overrides: Partial<TerminalControlsProps> = {}): TerminalControlsProps {
  return {
    altActive: false,
    ctrlActive: false,
    keyboardVisible: true,
    onArrow: jest.fn(),
    onEscape: jest.fn(),
    onKeyboardToggle: jest.fn(),
    onPaste: jest.fn(),
    onReturn: jest.fn(),
    onTerminalKey: jest.fn(),
    onToggleAlt: jest.fn(),
    onToggleCtrl: jest.fn(),
    onToggleTranscriptPager: jest.fn(),
    onCopyText: jest.fn(),
    running: true,
    toolchain: 'shell',
    transcriptPagerOpen: false,
    ...overrides,
  };
}

function render(element: React.ReactElement): ReactTestRenderer.ReactTestRenderer {
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(element);
  });
  return renderer;
}

const ALL_KEYS = [
  'terminal-key-esc',
  'terminal-key-slash',
  'terminal-key-dash',
  'terminal-keyboard-toggle',
  'terminal-key-arrow-up',
  'terminal-key-paste',
  'terminal-key-tab',
  'terminal-key-ctrl',
  'terminal-key-alt',
  'terminal-key-arrow-left',
  'terminal-key-arrow-down',
  'terminal-key-arrow-right',
  'terminal-key-copy-text',
  'terminal-key-return',
];

describe('TerminalControls', () => {
  test('the single-row keybar keeps every key and a whole Return key', () => {
    const renderer = render(<TerminalControls {...props({singleRow: true})} />);
    for (const testID of ALL_KEYS) {
      expect(renderer.root.findAllByProps({testID}).length).toBeGreaterThan(0);
    }
    expect(renderer.root.findAllByProps({testID: 'terminal-key-return-upper'})).toHaveLength(0);
    expect(renderer.root.findAllByProps({testID: 'terminal-key-return-notch'})).toHaveLength(0);
    ReactTestRenderer.act(() => renderer.unmount());
  });

  test('the default keybar draws Return across two rows', () => {
    const renderer = render(<TerminalControls {...props()} />);
    expect(renderer.root.findAllByProps({testID: 'terminal-key-return-upper'}).length).toBeGreaterThan(0);
    expect(renderer.root.findAllByProps({testID: 'terminal-key-return-notch'}).length).toBeGreaterThan(0);
    ReactTestRenderer.act(() => renderer.unmount());
  });
});
