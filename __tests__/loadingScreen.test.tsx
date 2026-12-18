import React from 'react';
import {Linking} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {LoadingScreen} from '../src/ui/LoadingScreen';

describe('LoadingScreen', () => {
  test('renders minimal splash-aligned boot view while checking runtime', async () => {
    const onRetry = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <LoadingScreen onRetry={onRetry} status="checking" />,
      );
    });

    expect(renderer.root.findAllByProps({testID: 'loading-screen'}).length).toBeGreaterThan(0);
    expect(renderer.root.findByProps({testID: 'loading-logo'}).props.fadeDuration).toBe(0);
    expect(renderer.root.findByProps({testID: 'loading-status'}).props.children).toBe('Starting…');
    expect(renderer.root.findAllByProps({testID: 'loading-retry'})).toHaveLength(0);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('renders frosted runtime preparation view while installing rootfs', async () => {
    const onRetry = jest.fn();
    const onDebugTerminal = jest.fn();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <LoadingScreen
          onDebugTerminal={onDebugTerminal}
          onRetry={onRetry}
          status="installing"
        />,
      );
    });

    expect(renderer.root.findByProps({testID: 'loading-status'}).props.children).toBe(
      'Preparing Alpine…',
    );
    await ReactTestRenderer.act(async () => {
      renderer.root.findByProps({testID: 'loading-debug-terminal'}).props.onPress();
    });
    expect(onDebugTerminal).toHaveBeenCalledTimes(1);

    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
  });

  test('renders manual download recovery on download_failed and wires retry, open URL, and import', async () => {
    const onRetry = jest.fn();
    const onImport = jest.fn();
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    let renderer!: ReactTestRenderer.ReactTestRenderer;
    try {
      await ReactTestRenderer.act(async () => {
        renderer = ReactTestRenderer.create(
          <LoadingScreen
            detail="download_failed"
            onImport={onImport}
            onRetry={onRetry}
            status="error"
          />,
        );
      });

      expect(
        renderer.root.findAllByProps({testID: 'loading-manual-download'}).length,
      ).toBeGreaterThan(0);
      expect(renderer.root.findByProps({testID: 'loading-status'}).props.children).toBe(
        'runtime=download_failed',
      );

      await ReactTestRenderer.act(async () => {
        renderer.root.findByProps({testID: 'loading-retry'}).props.onPress();
        renderer.root.findByProps({testID: 'loading-import-rootfs'}).props.onPress();
        renderer.root.findByProps({testID: 'loading-open-rootfs-url'}).props.onPress();
      });

      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onImport).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledTimes(1);
    } finally {
      open.mockRestore();
      await ReactTestRenderer.act(async () => {
        renderer.unmount();
      });
    }
  });
});
