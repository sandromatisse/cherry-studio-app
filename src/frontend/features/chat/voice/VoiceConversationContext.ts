import { createContext } from 'react';

/** Present inside a composer that can hold a spoken conversation, so its menus can offer it. */
export const VoiceConversationContext = createContext<{ start: () => void } | null>(null);
