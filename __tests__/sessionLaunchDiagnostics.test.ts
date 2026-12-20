import {isSubscribeSessionEventsResponse, isTerminalSessionExitEvent} from '../src/terminal/session/sessionContract';
import {installFailureDetails} from '../src/terminal/installFailure';

const launch = {stage: 'claude_failed', agentVersion: '2.1.310', commandExitCode: 137, distro: 'debian'};
const event = {type: 'exit', sessionId: 's-1-1', signal: 'sigkill', reason: 'process_exit', ...launch};

test('a live or detached exit carries the same bounded launch metadata', () => {
  expect(isTerminalSessionExitEvent(event)).toBe(true);
  const snapshot = {
    requestId: 'r-1', status: 'success', sessionId: 's-1-1', sessionState: 'exited',
    eventName: 'terminalSessionEvents', firstAvailableSeq: 1, lastEmittedSeq: 0,
    replayAvailable: true, exitReason: 'process_exit', signal: 'sigkill', ...launch,
  };
  expect(isSubscribeSessionEventsResponse(snapshot, 'r-1', 's-1-1', 0)).toBe(true);
  expect(isSubscribeSessionEventsResponse({...snapshot, sessionState: 'running'}, 'r-1', 's-1-1', 0)).toBe(false);
});

test.each([{stage: 'private'}, {agentVersion: '1.2.3/path'}, {distro: 'private'}, {commandExitCode: 300}])(
  'invalid exit metadata is rejected at the bridge and omitted from the report %j', invalid => {
    expect(isTerminalSessionExitEvent({...event, ...invalid})).toBe(false);
    const text = installFailureDetails({kind: 'unknown', ...launch, ...invalid});
    expect(text).not.toMatch(/private|path|300/);
  },
);
