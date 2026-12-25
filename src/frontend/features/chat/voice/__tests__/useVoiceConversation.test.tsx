import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { AgentMessageView } from '@/shared/contracts/agent';

import { announceSentReply } from '../../runtime/sentReplies';
import type { useDictation } from '../useDictation';
import { useVoiceConversation } from '../useVoiceConversation';

const mockToast = jest.fn();
const mockSpeak = jest.fn<Promise<void>, [string, unknown]>();
const mockStopSpeaking = jest.fn();
const mockSubmit = jest.fn<Promise<void>, [string]>();
let mockDraft = '';
let mockLive: AgentMessageView[] = [];
const mockListeners = new Set<() => void>();

jest.mock('@cherrystudio/ui/haptics', () => ({ haptics: { light: jest.fn() } }));
jest.mock('@cherrystudio/ui/components', () => ({
  useToast: () => ({ toast: { show: mockToast } }),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(() => effect(), [effect]);
  },
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/frontend/components/Composer', () => ({
  useComposerActions: () => ({ getState: () => ({ draft: mockDraft }) }),
  useComposerSurface: () => ({ streaming: false, submit: mockSubmit }),
}));
const mockVoice = { speak: mockSpeak, stopSpeaking: mockStopSpeaking };
jest.mock('@/frontend/data', () => ({ useBackendModule: () => mockVoice }));
jest.mock('../../runtime/ChatProvider', () => ({
  useAgentChatClient: () => ({
    client: {
      getState: () => ({ liveMessages: mockLive }),
      subscribe: (_sessionId: string, listener: () => void) => {
        mockListeners.add(listener);
        return () => {
          mockListeners.delete(listener);
        };
      },
    },
  }),
}));

function answer(status: AgentMessageView['status'], text: string): AgentMessageView {
  return {
    id: 'a1',
    sessionId: 's1',
    turnId: 't1',
    role: 'assistant',
    status,
    parts: [{ type: 'text', text }],
    stats: null,
    modelId: null,
    inferenceSnapshot: null,
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
  } as AgentMessageView;
}

function publish(messages: AgentMessageView[]) {
  mockLive = messages;
  for (const listener of [...mockListeners]) listener();
}

function fakeDictation(turns: boolean[]) {
  return {
    state: 'idle' as const,
    level: { value: 0 },
    start: jest.fn(async (_options?: { endOnPause?: boolean }) => {
      const spoke = turns.shift() ?? false;
      if (spoke) mockDraft = 'Che ore sono?';
      return spoke;
    }),
    stop: jest.fn(),
    cancel: jest.fn(),
  } as unknown as ReturnType<typeof useDictation>;
}

async function flush() {
  for (let i = 0; i < 6; i += 1) await act(async () => {});
}

describe('spoken conversation', () => {
  let conversation!: ReturnType<typeof useVoiceConversation>;
  function Probe({ dictation }: { dictation: ReturnType<typeof useDictation> }) {
    conversation = useVoiceConversation(dictation);
    return null;
  }

  let renderer: ReactTestRenderer | undefined;
  beforeEach(() => {
    jest.clearAllMocks();
    mockDraft = '';
    mockLive = [];
    mockListeners.clear();
    mockSpeak.mockResolvedValue(undefined);
  });
  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  test('listens until a pause, sends what was said, reads the answer, then listens again', async () => {
    const dictation = fakeDictation([true, false]);
    mockSubmit.mockImplementation(async () => {
      announceSentReply({ sessionId: 's1', assistantMessageId: 'a1' });
    });
    act(() => {
      renderer = create(<Probe dictation={dictation} />);
    });

    act(() => {
      void conversation.start();
    });
    await flush();
    expect(dictation.start).toHaveBeenCalledWith({ endOnPause: true });
    expect(mockSubmit).toHaveBeenCalledWith('Che ore sono?');
    expect(conversation.phase).toBe('thinking');
    expect(conversation.said).toBe('Che ore sono?');

    act(() => publish([answer('success', 'Sono le dieci.')]));
    await flush();
    expect(mockSpeak).toHaveBeenCalledWith(
      'Sono le dieci.',
      expect.objectContaining({ inputFormat: 'plainText' }),
    );
    expect(dictation.start).toHaveBeenCalledTimes(2);
    expect(conversation.phase).toBe('off');
  });

  test('a message the composer could not send ends the conversation without waiting', async () => {
    const dictation = fakeDictation([true]);
    mockSubmit.mockResolvedValue(undefined);
    act(() => {
      renderer = create(<Probe dictation={dictation} />);
    });

    act(() => {
      void conversation.start();
    });
    await flush();
    expect(mockListeners.size).toBe(0);
    expect(mockSpeak).not.toHaveBeenCalled();
    expect(conversation.phase).toBe('off');
  });

  test('ending while the answer is written leaves it to the chat and reads nothing', async () => {
    const dictation = fakeDictation([true]);
    mockSubmit.mockImplementation(async () => {
      announceSentReply({ sessionId: 's1', assistantMessageId: 'a1' });
    });
    act(() => {
      renderer = create(<Probe dictation={dictation} />);
    });

    act(() => {
      void conversation.start();
    });
    await flush();
    expect(conversation.phase).toBe('thinking');
    act(() => conversation.end());
    await flush();
    act(() => publish([answer('success', 'Sono le dieci.')]));
    await flush();
    expect(mockSpeak).not.toHaveBeenCalled();
    expect(mockToast).not.toHaveBeenCalled();
    expect(conversation.phase).toBe('off');
  });
});
