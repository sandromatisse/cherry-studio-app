import { DatabaseSync } from 'node:sqlite';

import { createTestDb } from '@/backend/data/services/__tests__/_testDb';

import { MobileConfigStore } from '../mobileConfigStore';

jest.mock('@/backend/data/dataApiChanges', () => ({ publishDataApiChanges: jest.fn() }));

let sqlite: DatabaseSync;
let store: MobileConfigStore;
let preferences: Record<string, unknown>;

const deepseek = {
  providerId: 'deepseek',
  updatedAt: 2000,
  provider: {
    presetProviderId: 'deepseek',
    name: 'DeepSeek',
    apiKeys: [{ id: 'k1', key: 'sk-dal-pc', isEnabled: true }],
    isEnabled: true,
  },
  models: [{ modelId: 'deepseek-chat', presetModelId: 'deepseek-chat', isEnabled: true }],
};

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  const db = createTestDb(sqlite);
  preferences = {};
  store = new MobileConfigStore({
    dbService: db.dbService,
    preference: {
      set: async (key: string, value: unknown) => void (preferences[key] = value),
    } as never,
  });
});

afterEach(() => sqlite.close());

test('a provider from another device is created with its key and model, then exported the same way', async () => {
  await store.applyProviders([deepseek]);

  const exported = await store.exportProviders();
  expect(exported).toEqual([
    expect.objectContaining({
      providerId: 'deepseek',
      provider: expect.objectContaining({ apiKeys: deepseek.provider.apiKeys, isEnabled: true }),
      models: [expect.objectContaining({ modelId: 'deepseek-chat', isEnabled: true })],
    }),
  ]);
});

test('applying again replaces keys and switches off models the other device no longer uses', async () => {
  await store.applyProviders([
    {
      ...deepseek,
      models: [
        ...deepseek.models,
        { modelId: 'deepseek-reasoner', presetModelId: 'deepseek-reasoner', isEnabled: true },
      ],
    },
  ]);
  await store.applyProviders([
    {
      ...deepseek,
      provider: { ...deepseek.provider, apiKeys: [{ id: 'k2', key: 'sk-nuova', isEnabled: true }] },
    },
  ]);

  const [entry] = await store.exportProviders();
  expect(entry.provider.apiKeys).toEqual([{ id: 'k2', key: 'sk-nuova', isEnabled: true }]);
  expect(entry.models.map((model) => model.modelId)).toEqual(['deepseek-chat']);
});

test('a removed provider loses its keys and leaves the export', async () => {
  await store.applyProviders([deepseek]);
  await store.removeProviders(['deepseek']);
  await expect(store.exportProviders()).resolves.toEqual([]);
});

test('Cherry subscription and providers bound to this phone never travel', async () => {
  await store.applyProviders([
    {
      ...deepseek,
      providerId: 'ollama',
      provider: { ...deepseek.provider, presetProviderId: 'ollama' },
    },
  ]);
  await expect(store.exportProviders()).resolves.toEqual([]);
});

test('the default model is shared only when it points to a provider that travels', async () => {
  await store.applySettings({
    defaultModel: 'deepseek::deepseek-chat',
    fallbackModels: ['openrouter::x'],
  });
  expect(preferences).toEqual({
    'agent.default_model_id': 'deepseek::deepseek-chat',
    'agent.fallback_model_ids': ['openrouter::x'],
  });
});

test('the stored default model travels with its change time, a Cherry one stays here', async () => {
  const put = (key: string, value: unknown, at: number) =>
    sqlite
      .prepare(
        'INSERT OR REPLACE INTO preference (scope, key, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run('default', key, JSON.stringify(value), at, at);
  put('agent.default_model_id', 'deepseek::deepseek-chat', 4000);
  put('agent.fallback_model_ids', ['cherryai-subscription::qwen', 'openrouter::x'], 5000);
  await expect(store.exportSettings()).resolves.toEqual({
    defaultModel: { value: 'deepseek::deepseek-chat', updatedAt: 4000 },
    fallbackModels: { value: ['openrouter::x'], updatedAt: 5000 },
  });
  put('agent.default_model_id', 'cherryai-subscription::qwen', 6000);
  await expect(store.exportSettings()).resolves.not.toHaveProperty('defaultModel');
});

test('web search choices and keys from the PC apply only for providers the phone knows', async () => {
  await store.applySettings({
    webSearch: {
      searchKeywords: 'duckduckgo',
      fetchUrls: 'jina',
      overrides: { tavily: { apiKeys: ['tv'] }, duckduckgo: {} },
    },
  });

  expect(preferences['chat.web_search.default_fetch_urls_provider']).toBe('jina');
  expect(preferences['chat.web_search.provider_overrides']).toEqual({
    tavily: { apiKeys: ['tv'] },
  });
  expect(preferences).not.toHaveProperty('chat.web_search.default_search_keywords_provider');
});
