import { useToast } from '@cherrystudio/ui/components';
import { haptics } from '@cherrystudio/ui/haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';

import { useComposerActions, useComposerSurface } from '@/frontend/components/Composer';
import { useBackendModule } from '@/frontend/data';
import { useI18n } from '@/frontend/i18n';
import { voiceErrorLabelKey } from '@/frontend/utils/voiceErrorLabel';

import { speechAssistantMessageText } from '../components/ChatWorkspace/utils/speechAssistantMessageText';
import { toAgentMessageListItem } from '../runtime/agentMessageProjection';
import { useAgentChatClient } from '../runtime/ChatProvider';
import { type SentReply, subscribeSentReplies } from '../runtime/sentReplies';
import type { useDictation } from './useDictation';
import { waitForReply } from './waitForReply';

type Dictation = ReturnType<typeof useDictation>;

export type VoiceConversationPhase = 'off' | 'listening' | 'thinking' | 'speaking';

const SPEECH_KEY = 'voice-conversation';

/**
 * Spoken turns, one after another: listen until the user pauses, send what was said, read the
 * answer aloud, then listen again. Ending it leaves the exchange in the chat as ordinary messages.
 */
export function useVoiceConversation(dictation: Dictation) {
  const { t } = useI18n();
  const { toast } = useToast();
  const voice = useBackendModule('voice');
  const { client } = useAgentChatClient();
  const { submit } = useComposerSurface();
  const { getState } = useComposerActions();
  const { start: listen, stop: stopListening, cancel: cancelListening } = dictation;
  const [phase, setPhase] = useState<VoiceConversationPhase>('off');
  const [said, setSaid] = useState('');
  const run = useRef<AbortController | null>(null);

  const speak = useCallback(
    (text: string) => {
      const title = t('settings.voice.speech.title');
      return voice.speak(text, {
        key: SPEECH_KEY,
        inputFormat: 'plainText',
        metadata: { title },
        systemLabels: {
          title,
          subtitle: 'Matisse Studio',
          channelName: title,
          play: t('voice.speech.resume'),
          pause: t('voice.speech.pause'),
          stop: t('voice.speech.stop'),
        },
      });
    },
    [t, voice],
  );

  const start = useCallback(async () => {
    if (run.current) return;
    const controller = new AbortController();
    run.current = controller;
    const { signal } = controller;
    haptics.light();
    try {
      while (!signal.aborted) {
        setPhase('listening');
        setSaid('');
        const spoke = await listen({ endOnPause: true });
        if (!spoke || signal.aborted) break;
        const text = getState().draft;
        setSaid(text);
        setPhase('thinking');
        let sent: SentReply | undefined;
        const unsubscribe = subscribeSentReplies((reply) => {
          sent ??= reply;
        });
        try {
          await submit(text);
        } finally {
          unsubscribe();
        }
        // The composer already reported why the message was not sent.
        if (!sent || signal.aborted) break;
        const answer = await waitForReply(client, sent, signal);
        const parts = toAgentMessageListItem(answer)?.data.parts ?? [];
        const reply = speechAssistantMessageText(parts);
        if (!reply || signal.aborted) break;
        setPhase('speaking');
        await speak(reply);
      }
    } catch (error) {
      if (!signal.aborted) toast.show({ label: t(voiceErrorLabelKey(error)), variant: 'danger' });
    } finally {
      if (run.current === controller) {
        run.current = null;
        setPhase('off');
        setSaid('');
      }
    }
  }, [client, getState, listen, speak, submit, t, toast]);

  /** Ends the conversation; an answer still being written stays in the chat. */
  const end = useCallback(() => {
    const controller = run.current;
    if (!controller) return;
    run.current = null;
    controller.abort();
    cancelListening();
    voice.stopSpeaking({ key: SPEECH_KEY });
    setPhase('off');
    setSaid('');
  }, [cancelListening, voice]);

  /** Sends what was said so far, or cuts the reading short to speak again. */
  const advance = useCallback(() => {
    if (phase === 'listening') stopListening();
    else if (phase === 'speaking') voice.stopSpeaking({ key: SPEECH_KEY });
  }, [phase, stopListening, voice]);

  useFocusEffect(useCallback(() => end, [end]));

  return useMemo(() => ({ phase, said, start, end, advance }), [advance, end, phase, said, start]);
}
