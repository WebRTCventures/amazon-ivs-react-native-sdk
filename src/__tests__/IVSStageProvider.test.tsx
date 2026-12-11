jest.mock('../spec/NativeAmazonIvsRealTime', () => {
  const { createMockNative } = require('./mockNative');
  const mock = createMockNative();
  (global as any).__ivsMock = mock;
  return { __esModule: true, default: mock.module };
});

import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import { IVSStage } from '../core/IVSStage';
import { IVSStageProvider } from '../react/IVSStageProvider';
import {
  useAudioRoute,
  useLocalMedia,
  useParticipants,
  useParticipantStreams,
  useStage,
} from '../react/hooks';
import type { MockNative } from './mockNative';

function mockNative(): MockNative {
  return (global as any).__ivsMock as MockNative;
}

function Probe({ onParticipants }: { onParticipants: (p: unknown) => void }) {
  const participants = useParticipants();
  onParticipants(participants);
  return null;
}

function StreamsProbe({
  id,
  onStreams,
}: {
  id: string;
  onStreams: (s: unknown) => void;
}) {
  onStreams(useParticipantStreams(id));
  return null;
}

describe('IVSStageProvider reconcile', () => {
  beforeEach(() => {
    IVSStage._resetActiveStageForTests();
    jest.clearAllMocks();
    const mock = mockNative();
    mock.state.connectionState = 'disconnected';
    mock.state.participants = [];
  });

  afterEach(() => {
    IVSStage._resetActiveStageForTests();
  });

  it('does not lose events arriving before listParticipants snapshot', async () => {
    let resolveList: (v: unknown) => void = () => undefined;
    (mockNative().module.listParticipants as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        })
    );
    (mockNative().module.readState as jest.Mock).mockResolvedValueOnce({
      connectionState: 'disconnected',
      publishEnabled: false,
      publishState: 'notPublished',
      microphoneEnabled: true,
      cameraEnabled: true,
      cameraPosition: 'front',
      audioOutput: 'auto',
    });

    const seen: unknown[] = [];
    render(
      <IVSStageProvider>
        <Probe onParticipants={(p) => seen.push(p)} />
      </IVSStageProvider>
    );

    // Wait until provider has subscribed (listParticipants called) but
    // snapshot is still pending — then emit so the event is buffered.
    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );

    await act(async () => {
      mockNative().emit.participantJoined({
        participantId: 'remote-1',
        userId: 'bob',
        isLocal: false,
        attributes: {},
        publishState: 'published',
        subscribeState: 'subscribed',
        streams: [],
      });
    });

    await act(async () => {
      resolveList([]);
    });

    await waitFor(() => {
      const last = seen[seen.length - 1] as Array<{ participantId: string }>;
      expect(last?.some((p) => p.participantId === 'remote-1')).toBe(true);
    });
  });

  it('participantLeft removes and streamsChanged replaces wholesale', async () => {
    const seen: Array<Array<{ participantId: string; streams: unknown[] }>> =
      [];
    render(
      <IVSStageProvider>
        <Probe onParticipants={(p) => seen.push(p as (typeof seen)[number])} />
      </IVSStageProvider>
    );

    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );

    await act(async () => {
      mockNative().emit.participantJoined({
        participantId: 'r1',
        userId: 'bob',
        isLocal: false,
        attributes: {},
        publishState: 'published',
        subscribeState: 'subscribed',
        streams: [
          {
            mediaType: 'video',
            isMuted: false,
            deviceType: 'camera',
            urn: 'u1',
          },
        ],
      });
    });

    await waitFor(() => {
      const last = seen[seen.length - 1]!;
      expect(last.some((p) => p.participantId === 'r1')).toBe(true);
    });

    await act(async () => {
      mockNative().emit.streamsChanged({
        participantId: 'r1',
        streams: [
          {
            mediaType: 'audio',
            isMuted: true,
            deviceType: 'microphone',
            urn: 'a1',
          },
        ],
      });
    });

    await waitFor(() => {
      const last = seen[seen.length - 1]!;
      const p = last.find((x) => x.participantId === 'r1')!;
      expect(p.streams).toHaveLength(1);
      expect((p.streams[0] as { mediaType: string }).mediaType).toBe('audio');
    });

    await act(async () => {
      mockNative().emit.participantLeft({ participantId: 'r1' });
    });
    await waitFor(() => {
      const last = seen[seen.length - 1]!;
      expect(last.some((p) => p.participantId === 'r1')).toBe(false);
    });
  });

  it('hook selectors return values for missing participant', async () => {
    const streamRefs: unknown[] = [];
    function StageProbe() {
      useStage();
      return (
        <StreamsProbe id="missing" onStreams={(s) => streamRefs.push(s)} />
      );
    }
    render(
      <IVSStageProvider>
        <StageProbe />
      </IVSStageProvider>
    );
    await waitFor(() => expect(streamRefs.length).toBeGreaterThan(0));
    expect(streamRefs[streamRefs.length - 1]).toEqual([]);
  });
});

function remoteParticipant(
  id: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    participantId: id,
    userId: `user-${id}`,
    isLocal: false,
    attributes: { username: id },
    publishState: 'published',
    subscribeState: 'subscribed',
    streams: [
      {
        mediaType: 'video',
        isMuted: false,
        deviceType: 'camera',
        urn: `v-${id}`,
      },
    ],
    ...overrides,
  };
}

describe('IVSStageProvider referential stability', () => {
  beforeEach(() => {
    IVSStage._resetActiveStageForTests();
    jest.clearAllMocks();
    const mock = mockNative();
    mock.state.connectionState = 'disconnected';
    mock.state.participants = [];
  });

  afterEach(() => {
    IVSStage._resetActiveStageForTests();
  });

  async function renderWithParticipant(seen: unknown[]) {
    render(
      <IVSStageProvider>
        <Probe onParticipants={(p) => seen.push(p)} />
      </IVSStageProvider>
    );
    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );
    await act(async () => {
      mockNative().emit.participantJoined(remoteParticipant('r1'));
    });
    await waitFor(() => {
      const last = seen[seen.length - 1] as Array<{ participantId: string }>;
      expect(last?.some((p) => p.participantId === 'r1')).toBe(true);
    });
  }

  it('unchanged participants keep identity when another participant joins', async () => {
    const seen: unknown[] = [];
    await renderWithParticipant(seen);
    const before = (
      seen[seen.length - 1] as Array<{ participantId: string }>
    ).find((p) => p.participantId === 'r1');

    await act(async () => {
      mockNative().emit.participantJoined(remoteParticipant('r2'));
    });

    await waitFor(() => {
      const last = seen[seen.length - 1] as Array<{ participantId: string }>;
      expect(last.some((p) => p.participantId === 'r2')).toBe(true);
    });
    const after = (
      seen[seen.length - 1] as Array<{ participantId: string }>
    ).find((p) => p.participantId === 'r1');
    expect(after).toBe(before);
  });

  it('value-equal update for the named participant preserves identity (fresh streams array)', async () => {
    const seen: unknown[] = [];
    await renderWithParticipant(seen);
    const before = (
      seen[seen.length - 1] as Array<{ participantId: string }>
    ).find((p) => p.participantId === 'r1');

    // Fresh payload objects — same values, new references. This is what a
    // freshly-mapped native event always looks like.
    await act(async () => {
      mockNative().emit.participantUpdated(remoteParticipant('r1'));
    });

    const after = (
      seen[seen.length - 1] as Array<{ participantId: string }>
    ).find((p) => p.participantId === 'r1');
    expect(after).toBe(before);
  });

  it('value change for the named participant yields a new identity', async () => {
    const seen: unknown[] = [];
    await renderWithParticipant(seen);
    const before = (
      seen[seen.length - 1] as Array<{ participantId: string }>
    ).find((p) => p.participantId === 'r1');

    await act(async () => {
      mockNative().emit.participantUpdated(
        remoteParticipant('r1', { publishState: 'notPublished' })
      );
    });

    await waitFor(() => {
      const last = seen[seen.length - 1] as Array<{
        participantId: string;
        publishState: string;
      }>;
      const p = last.find((x) => x.participantId === 'r1')!;
      expect(p.publishState).toBe('notPublished');
      expect(p).not.toBe(before);
    });
  });

  it('stream mute toggle yields a new identity', async () => {
    const seen: unknown[] = [];
    await renderWithParticipant(seen);
    const before = (
      seen[seen.length - 1] as Array<{ participantId: string }>
    ).find((p) => p.participantId === 'r1');

    await act(async () => {
      mockNative().emit.streamsChanged({
        participantId: 'r1',
        streams: [
          {
            mediaType: 'video',
            isMuted: true,
            deviceType: 'camera',
            urn: 'v-r1',
          },
        ],
      });
    });

    await waitFor(() => {
      const last = seen[seen.length - 1] as Array<{
        participantId: string;
        streams: Array<{ isMuted: boolean }>;
      }>;
      const p = last.find((x) => x.participantId === 'r1')!;
      expect(p.streams[0]!.isMuted).toBe(true);
      expect(p).not.toBe(before);
    });
  });

  it('participantUpdated upserts a participant not seen before', async () => {
    const seen: unknown[] = [];
    render(
      <IVSStageProvider>
        <Probe onParticipants={(p) => seen.push(p)} />
      </IVSStageProvider>
    );
    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );

    await act(async () => {
      mockNative().emit.participantUpdated(remoteParticipant('r9'));
    });

    await waitFor(() => {
      const last = seen[seen.length - 1] as Array<{ participantId: string }>;
      expect(last.some((p) => p.participantId === 'r9')).toBe(true);
    });
  });
});

describe('IVSStageProvider audio route and errors', () => {
  beforeEach(() => {
    IVSStage._resetActiveStageForTests();
    jest.clearAllMocks();
    const mock = mockNative();
    mock.state.connectionState = 'disconnected';
    mock.state.participants = [];
  });

  afterEach(() => {
    IVSStage._resetActiveStageForTests();
  });

  it('audioRouteChanged updates useAudioRoute', async () => {
    const routes: unknown[] = [];
    function RouteProbe() {
      routes.push(useAudioRoute().audioRoute);
      return null;
    }
    render(
      <IVSStageProvider>
        <RouteProbe />
      </IVSStageProvider>
    );
    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );

    await act(async () => {
      mockNative().emit.audioRoute({
        output: 'bluetooth',
        activeOutput: 'bluetooth',
        availableOutputs: ['speaker', 'earpiece', 'bluetooth'],
      });
    });

    await waitFor(() => {
      const last = routes[routes.length - 1] as { activeOutput: string };
      expect(last.activeOutput).toBe('bluetooth');
    });
  });

  it('stage error event surfaces in context and clearError resets it', async () => {
    const errors: unknown[] = [];
    let clear: () => void = () => undefined;
    function ErrorProbe() {
      const { error, clearError } = useStage();
      errors.push(error);
      clear = clearError;
      return null;
    }
    render(
      <IVSStageProvider>
        <ErrorProbe />
      </IVSStageProvider>
    );
    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );

    await act(async () => {
      mockNative().emit.error({
        code: 'network',
        message: 'connection dropped',
        isFatal: false,
      });
    });

    await waitFor(() => {
      const last = errors[errors.length - 1] as { code?: string } | null;
      expect(last?.code).toBe('network');
    });

    await act(async () => {
      clear();
    });
    expect(errors[errors.length - 1]).toBeNull();
  });
});

function resetMock() {
  IVSStage._resetActiveStageForTests();
  jest.clearAllMocks();
  const mock = mockNative();
  mock.state.connectionState = 'disconnected';
  mock.state.publishEnabled = false;
  mock.state.publishState = 'notPublished';
  mock.state.microphoneEnabled = true;
  mock.state.cameraEnabled = true;
  mock.state.participants = [];
}

/** Lets pending promises and the deferred teardown settle. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('IVSStageProvider lifecycle', () => {
  beforeEach(resetMock);
  afterEach(() => {
    IVSStage._resetActiveStageForTests();
  });

  it('keeps one working stage when StrictMode replays its effects', async () => {
    let ids: string[] = [];
    let ctx: ReturnType<typeof useStage> | null = null;
    function LifecycleProbe() {
      ids = useParticipants().map((p) => p.participantId);
      ctx = useStage();
      return null;
    }
    render(
      <React.StrictMode>
        <IVSStageProvider>
          <LifecycleProbe />
        </IVSStageProvider>
      </React.StrictMode>
    );
    await settle();
    expect(mockNative().module.leaveStage).not.toHaveBeenCalled();

    await act(async () => {
      mockNative().emit.participantJoined(remoteParticipant('remote-1'));
    });
    expect(ids).toEqual(['remote-1']);

    await act(async () => {
      await ctx!.join('token');
    });
    expect(ctx!.connectionState).toBe('connected');
    expect(IVSStage._getActiveStageForTests()).toBe(ctx!.stage);
  });

  it('auto-joins once under StrictMode', async () => {
    render(
      <React.StrictMode>
        <IVSStageProvider token="token">{null}</IVSStageProvider>
      </React.StrictMode>
    );
    await settle();
    expect(mockNative().module.joinStage).toHaveBeenCalledTimes(1);
    expect(mockNative().module.leaveStage).not.toHaveBeenCalled();
  });

  it('a child that joins in a mount effect ends connected under StrictMode', async () => {
    let ctx: ReturnType<typeof useStage> | null = null;
    function JoinOnMount() {
      ctx = useStage();
      const { join } = ctx;
      React.useEffect(() => {
        join('token').catch(() => undefined);
      }, [join]);
      return null;
    }
    render(
      <React.StrictMode>
        <IVSStageProvider>
          <JoinOnMount />
        </IVSStageProvider>
      </React.StrictMode>
    );
    await settle();
    expect(ctx!.connectionState).toBe('connected');
    expect(IVSStage._getActiveStageForTests()).toBe(ctx!.stage);
  });

  it('sibling providers both keep their stage under StrictMode', async () => {
    const stages: IVSStage[] = [];
    function StageProbe({ index }: { index: number }) {
      stages[index] = useStage().stage;
      return null;
    }
    render(
      <React.StrictMode>
        <IVSStageProvider>
          <StageProbe index={0} />
        </IVSStageProvider>
        <IVSStageProvider>
          <StageProbe index={1} />
        </IVSStageProvider>
      </React.StrictMode>
    );
    await settle();
    expect(mockNative().module.leaveStage).not.toHaveBeenCalled();
    await expect(stages[0]!.readState()).resolves.toBeDefined();
    await expect(stages[1]!.readState()).resolves.toBeDefined();
  });

  it('a provider replaced while joined leaves before the new one joins', async () => {
    let ctx: ReturnType<typeof useStage> | null = null;
    function StageProbe() {
      ctx = useStage();
      return null;
    }
    const tree = (room: string) => (
      <IVSStageProvider key={room} token={`token-${room}`}>
        <StageProbe />
      </IVSStageProvider>
    );
    const view = render(tree('a'));
    await settle();
    expect(ctx!.connectionState).toBe('connected');

    view.rerender(tree('b'));
    await settle();
    const { joinStage, leaveStage } = mockNative().module;
    expect(joinStage).toHaveBeenCalledTimes(2);
    expect(joinStage).toHaveBeenLastCalledWith('token-b', { publish: false });
    // The old provider's leave is sent before the new one reads native state.
    expect((leaveStage as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      (joinStage as jest.Mock).mock.invocationCallOrder[1]!
    );
    expect(ctx!.connectionState).toBe('connected');
    expect(IVSStage._getActiveStageForTests()).toBe(ctx!.stage);
  });

  it('leaves and disposes its stage on unmount', async () => {
    let stage: IVSStage | null = null;
    function StageProbe() {
      stage = useStage().stage;
      return null;
    }
    const view = render(
      <IVSStageProvider token="token">
        <StageProbe />
      </IVSStageProvider>
    );
    await settle();
    expect(IVSStage._getActiveStageForTests()).toBe(stage);

    view.unmount();
    await settle();
    expect(mockNative().module.leaveStage).toHaveBeenCalledTimes(1);
    expect(IVSStage._getActiveStageForTests()).toBeNull();
    await expect(stage!.join('token')).rejects.toMatchObject({
      code: 'disposed',
    });
  });

  it('unmount during a pending auto-join leaves the slot free', async () => {
    let resolveJoin: () => void = () => undefined;
    (mockNative().module.joinStage as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveJoin = resolve;
        })
    );
    const view = render(
      <IVSStageProvider token="token">{null}</IVSStageProvider>
    );
    await waitFor(() =>
      expect(mockNative().module.joinStage).toHaveBeenCalled()
    );

    view.unmount();
    await settle();
    resolveJoin();
    await settle();
    expect(IVSStage._getActiveStageForTests()).toBeNull();

    const next = new IVSStage();
    await next.join('token-b');
    expect(IVSStage._getActiveStageForTests()).toBe(next);
    next.dispose();
  });

  it('starts a new stage when its effects are re-created after a teardown', async () => {
    let ids: string[] = [];
    let stage: IVSStage | null = null;
    function LifecycleProbe() {
      ids = useParticipants().map((p) => p.participantId);
      stage = useStage().stage;
      return null;
    }
    const tree = (mode: 'visible' | 'hidden') => (
      <React.Activity mode={mode}>
        <IVSStageProvider>
          <LifecycleProbe />
        </IVSStageProvider>
      </React.Activity>
    );
    const view = render(tree('visible'));
    await settle();
    const first = stage;

    view.rerender(tree('hidden'));
    await settle();
    expect(mockNative().module.leaveStage).toHaveBeenCalledTimes(1);

    view.rerender(tree('visible'));
    await settle();
    expect(stage).not.toBe(first);
    await act(async () => {
      mockNative().emit.participantJoined(remoteParticipant('remote-1'));
    });
    expect(ids).toEqual(['remote-1']);
  });
});

describe('IVSStageProvider failure handling', () => {
  beforeEach(resetMock);
  afterEach(() => {
    IVSStage._resetActiveStageForTests();
  });

  it.each([
    ['setMicrophoneEnabled', 'microphoneEnabled', true],
    ['setCameraEnabled', 'cameraEnabled', true],
    ['setPublishEnabled', 'publishEnabled', false],
  ] as const)(
    'a rejected %s keeps the value it had',
    async (method, flag, current) => {
      let media: ReturnType<typeof useLocalMedia> | null = null;
      function MediaProbe() {
        media = useLocalMedia();
        return null;
      }
      render(
        <IVSStageProvider>
          <MediaProbe />
        </IVSStageProvider>
      );
      await settle();
      expect(media![flag]).toBe(current);

      (mockNative().module[method] as jest.Mock).mockRejectedValueOnce(
        new Error('transient')
      );
      // Same value as now: rolling back to the opposite would be wrong.
      await act(async () => {
        await media![method](current).catch(() => undefined);
      });
      expect(media![flag]).toBe(current);
    }
  );

  it('overlapping toggles settle on native state when the later one is rejected', async () => {
    let media: ReturnType<typeof useLocalMedia> | null = null;
    function MediaProbe() {
      media = useLocalMedia();
      return null;
    }
    render(
      <IVSStageProvider>
        <MediaProbe />
      </IVSStageProvider>
    );
    await settle();
    const setMic = mockNative().module.setMicrophoneEnabled as jest.Mock;
    setMic.mockImplementationOnce(async (enabled: boolean) => {
      mockNative().state.microphoneEnabled = enabled;
    });
    setMic.mockRejectedValueOnce(new Error('transient'));

    // Both start before a re-render, so the second one's "previous" is stale.
    await act(async () => {
      await Promise.all([
        media!.setMicrophoneEnabled(false),
        media!.setMicrophoneEnabled(true).catch(() => undefined),
      ]);
    });
    await settle();
    expect(mockNative().state.microphoneEnabled).toBe(false);
    expect(media!.microphoneEnabled).toBe(false);
  });

  it('applies events after a failed start-up read', async () => {
    let ids: string[] = [];
    let error: unknown = null;
    function FailureProbe() {
      ids = useParticipants().map((p) => p.participantId);
      error = useStage().error;
      return null;
    }
    (mockNative().module.readState as jest.Mock).mockRejectedValueOnce(
      new Error('transient')
    );
    render(
      <IVSStageProvider>
        <FailureProbe />
      </IVSStageProvider>
    );
    await waitFor(() =>
      expect(mockNative().module.listParticipants).toHaveBeenCalled()
    );
    // Arrives while start-up is still pending, so it is buffered.
    await act(async () => {
      mockNative().emit.participantJoined(remoteParticipant('remote-1'));
    });
    await settle();
    expect(error).not.toBeNull();
    expect(ids).toEqual(['remote-1']);

    await act(async () => {
      mockNative().emit.participantLeft({ participantId: 'remote-1' });
    });
    expect(ids).toEqual([]);
  });
});
