import { RecordingControl, Typography, VoiceVisualizer } from '@cherrystudio/ui/components';
import { useRef } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { useComposerPresentationActions } from '@/frontend/components/Composer';
import { useI18n } from '@/frontend/i18n';

import { DictationStatus } from './DictationStatus';
import { DictationTranscript } from './DictationVoiceOverlay';
import type { DictationState } from './useDictation';
import type { VoiceConversationPhase } from './useVoiceConversation';

/**
 * The full-screen voice surface for a spoken conversation. It stays open across turns: the live
 * transcript while listening, then what was said while the answer is written and read aloud.
 */
export function VoiceConversationOverlay({
  dictationState,
  level,
  onAdvance,
  onEnd,
  phase,
  said,
}: {
  dictationState: DictationState;
  level: SharedValue<number>;
  onAdvance: () => void;
  onEnd: () => void;
  phase: Exclude<VoiceConversationPhase, 'off'>;
  said: string;
}) {
  const { t } = useI18n();
  const { dismissInput } = useComposerPresentationActions();
  const hasDismissedRef = useRef(false);
  const listening = phase === 'listening';
  const visualPhase = listening
    ? dictationState === 'idle'
      ? 'starting'
      : dictationState
    : phase === 'thinking'
      ? 'finishing'
      : 'listening';

  return (
    <VoiceVisualizer.Overlay
      cancelLabel={t('voice.conversation.end')}
      finishLabel={t(
        phase === 'speaking' ? 'voice.conversation.interrupt' : 'voice.conversation.send',
      )}
      onCancel={onEnd}
      onFinish={onAdvance}
      onShow={() => {
        if (hasDismissedRef.current) return;
        hasDismissedRef.current = true;
        dismissInput();
      }}
      phase={visualPhase}
      rawLevel={level}
      status={
        listening ? (
          dictationState === 'listening' || dictationState === 'finishing' ? (
            <DictationStatus state={dictationState} />
          ) : null
        ) : (
          <RecordingControl.Status
            label={t(
              phase === 'thinking' ? 'voice.conversation.thinking' : 'voice.conversation.speaking',
            )}
            testID="chat-voice-conversation-status"
          />
        )
      }
      transcript={
        listening ? (
          <DictationTranscript />
        ) : said ? (
          <Typography.SectionTitle
            align="center"
            emphasis="medium"
            numberOfLines={6}
            testID="chat-voice-conversation-said"
          >
            {said}
          </Typography.SectionTitle>
        ) : null
      }
    />
  );
}
