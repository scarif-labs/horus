import type {DownloadSources} from '../../terminal/downloadSources';
import type {OnboardingActions} from './types';

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

/**
 * Non-destructive simulated onboarding actions for `__DEV__` previews so you
 * can walk through all 5 First Boot beats (including live download/tools
 * progress) without modifying the installed rootfs or user profile.
 */
export function createDevOnboardingPreviewActions(onExit: () => void): OnboardingActions {
  let rootfsStage: string | undefined;
  let toolsStage: string | undefined;
  let sources: DownloadSources = {};

  return {
    installRootfs: async () => {
      const stages: readonly [string, number][] = [
        ['Downloading Linux… 18%', 900],
        ['Downloading Linux… 46%', 1000],
        ['Downloading Linux… 79%', 1000],
        ['Unpacking Linux…', 900],
      ];
      for (const [label, duration] of stages) {
        rootfsStage = label;
        await delay(duration);
      }
      rootfsStage = undefined;
      return {kind: 'success'};
    },
    importRootfs: async () => {
      rootfsStage = 'Unpacking Linux…';
      await delay(800);
      rootfsStage = undefined;
      return {kind: 'success'};
    },
    readRootfsProgress: async () => rootfsStage,
    readToolsProgress: async () => toolsStage,
    saveProfile: async (_user, {skipTools, onToolsReady}) => {
      if (!skipTools) {
        const stages: readonly [string, number][] = [
          ['Installing packages… 24%', 1100],
          ['Installing packages… 61%', 1100],
          ['Installing packages… 94%', 1000],
        ];
        for (const [label, duration] of stages) {
          toolsStage = label;
          await delay(duration);
        }
      }
      toolsStage = undefined;
      onToolsReady();
      await delay(700);
      return {kind: 'success'};
    },
    readDownloadSources: async () => sources,
    saveDownloadSources: async next => {
      sources = next;
      return true;
    },
    done: onExit,
  };
}
