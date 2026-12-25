import type { UniqueModelId } from '@/shared/data/types/model';

import { nextFallbackModelIds } from '../ModelSettingsScreen';

const deepseek = 'deepseek::deepseek-flash' as UniqueModelId;
const groq = 'groq::llama-3.3-70b' as UniqueModelId;
const gemini = 'gemini::gemini-flash' as UniqueModelId;

describe('nextFallbackModelIds', () => {
  test('appends, replaces and removes a fallback without duplicates', () => {
    expect(nextFallbackModelIds([], 0, deepseek)).toEqual([deepseek]);
    expect(nextFallbackModelIds([deepseek], 1, groq)).toEqual([deepseek, groq]);
    expect(nextFallbackModelIds([deepseek, groq], 1, gemini)).toEqual([deepseek, gemini]);
    expect(nextFallbackModelIds([deepseek, groq], 0, deepseek)).toEqual([groq]);
    expect(nextFallbackModelIds([deepseek, groq], 2, deepseek)).toEqual([deepseek, groq]);
  });
});
