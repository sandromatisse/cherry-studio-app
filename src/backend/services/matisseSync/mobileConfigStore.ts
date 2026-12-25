import { and, eq, inArray } from 'drizzle-orm';

import { storageMutationGate } from '@/backend/core/storage/StorageMutationGate';
import { publishDataApiChanges } from '@/backend/data/dataApiChanges';
import type { Database, DbService } from '@/backend/data/db/DbService';
import {
  DEFAULT_PREFERENCE_SCOPE,
  preferenceTable,
  userModelTable,
  userProviderTable,
} from '@/backend/data/db/schemas';
import type { PreferenceService } from '@/backend/data/PreferenceService';
import { providerChangePaths } from '@/backend/data/services/ProviderService';
import { insertWithOrderKey } from '@/backend/data/services/utils/orderKey';
import { CLOUD_PROVIDER_ID } from '@/shared/contracts/cloud';
import { createUniqueModelId } from '@/shared/data/types/model';
import {
  WEB_SEARCH_PROVIDER_IDS,
  type WebSearchProviderId,
  type WebSearchProviderOverrides,
} from '@/shared/data/types/webSearch';

import {
  type ConfigModel,
  type ConfigProvider,
  type ConfigSetting,
  type ConfigSettingName,
  type ConfigStore,
  DEVICE_ONLY_PROVIDERS,
  MODEL_FIELDS,
  PROVIDER_FIELDS,
} from './configSync';

const SETTING_KEYS = {
  defaultModel: 'agent.default_model_id',
  fallbackModels: 'agent.fallback_model_ids',
} as const satisfies Partial<Record<ConfigSettingName, string>>;

/** The web search choices and keys, under the same names on the PC. */
const WEB_SEARCH_KEYS = {
  searchKeywords: 'chat.web_search.default_search_keywords_provider',
  fetchUrls: 'chat.web_search.default_fetch_urls_provider',
  overrides: 'chat.web_search.provider_overrides',
} as const;

const WEB_SEARCH_PROVIDERS: ReadonlySet<string> = new Set(WEB_SEARCH_PROVIDER_IDS);

function isWebSearchProvider(id: unknown): id is WebSearchProviderId {
  return typeof id === 'string' && WEB_SEARCH_PROVIDERS.has(id);
}

/** Cherry's own subscription and providers bound to this phone stay here. */
export function isPortableProvider(providerId: string): boolean {
  if (DEVICE_ONLY_PROVIDERS.has(providerId)) return false;
  return !(providerId === CLOUD_PROVIDER_ID || providerId.startsWith('cherryai'));
}

function providerOfModel(uniqueId: unknown): string | null {
  if (typeof uniqueId !== 'string') return null;
  const at = uniqueId.indexOf('::');
  return at > 0 ? uniqueId.slice(0, at) : null;
}

function pick(source: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) if (source[field] !== undefined) out[field] = source[field];
  return out;
}

export interface MobileConfigStoreDeps {
  dbService: DbService;
  preference: Pick<PreferenceService, 'set'>;
}

/** The phone's providers, models and default model, as the settings sync sees them. */
export class MobileConfigStore implements ConfigStore {
  constructor(private readonly deps: MobileConfigStoreDeps) {}

  async exportProviders(): Promise<ConfigProvider[]> {
    return this.deps.dbService.withReadDb(async (db) => {
      const providers = await db.select().from(userProviderTable);
      const portable = providers.filter(
        (row) =>
          isPortableProvider(row.providerId) &&
          ((row.apiKeys ?? []).length > 0 || row.isEnabled || row.presetProviderId === null),
      );
      if (portable.length === 0) return [];
      const models = await db
        .select()
        .from(userModelTable)
        .where(
          and(
            inArray(
              userModelTable.providerId,
              portable.map((row) => row.providerId),
            ),
            eq(userModelTable.isEnabled, true),
          ),
        );
      return portable.map((row) => {
        const own = models.filter((model) => model.providerId === row.providerId);
        return {
          providerId: row.providerId,
          updatedAt: Math.max(row.updatedAt, ...own.map((model) => model.updatedAt)),
          provider: pick(row as unknown as Record<string, unknown>, PROVIDER_FIELDS),
          models: own.map(
            (model) =>
              pick(model as unknown as Record<string, unknown>, MODEL_FIELDS) as ConfigModel,
          ),
        };
      });
    });
  }

  async applyProviders(entries: ConfigProvider[]): Promise<void> {
    const usable = entries.filter((entry) => isPortableProvider(entry.providerId));
    if (usable.length === 0) return;
    await this.deps.dbService.withWriteTx(async (tx) => {
      storageMutationGate.assertWritable();
      for (const entry of usable) await applyOne(tx, entry);
    });
    publishDataApiChanges([
      ...new Set(usable.flatMap((entry) => providerChangePaths(entry.providerId, 'all'))),
      '/models',
    ]);
  }

  async removeProviders(providerIds: string[]): Promise<void> {
    const ids = providerIds.filter(isPortableProvider);
    if (ids.length === 0) return;
    await this.deps.dbService.withWriteTx(async (tx) => {
      storageMutationGate.assertWritable();
      await tx
        .update(userProviderTable)
        .set({ apiKeys: [], isEnabled: false })
        .where(inArray(userProviderTable.providerId, ids));
      await tx
        .update(userModelTable)
        .set({ isEnabled: false })
        .where(inArray(userModelTable.providerId, ids));
    });
    publishDataApiChanges([
      ...new Set(ids.flatMap((id) => providerChangePaths(id, 'all'))),
      '/models',
    ]);
  }

  async exportSettings(): Promise<Partial<Record<ConfigSettingName, ConfigSetting>>> {
    const rows = await this.deps.dbService.withReadDb((db) =>
      db
        .select()
        .from(preferenceTable)
        .where(
          and(
            eq(preferenceTable.scope, DEFAULT_PREFERENCE_SCOPE),
            inArray(preferenceTable.key, [
              ...Object.values(SETTING_KEYS),
              ...Object.values(WEB_SEARCH_KEYS),
            ]),
          ),
        ),
    );
    const out: Partial<Record<ConfigSettingName, ConfigSetting>> = {};
    const portableModel = (id: unknown) => {
      const provider = providerOfModel(id);
      return provider !== null && isPortableProvider(provider);
    };
    const webRows = Object.values(WEB_SEARCH_KEYS).map((key) =>
      rows.find((candidate) => candidate.key === key),
    );
    if (webRows.some(Boolean)) {
      const [search, fetch, overrides] = webRows;
      out.webSearch = {
        value: {
          searchKeywords: search?.value ?? null,
          fetchUrls: fetch?.value ?? null,
          overrides: overrides?.value ?? {},
        },
        updatedAt: Math.max(...webRows.map((row) => row?.updatedAt ?? 0)),
      };
    }
    for (const [name, key] of Object.entries(SETTING_KEYS) as [ConfigSettingName, string][]) {
      const row = rows.find((candidate) => candidate.key === key);
      if (!row) continue;
      if (name === 'defaultModel' && portableModel(row.value)) {
        out[name] = { value: row.value, updatedAt: row.updatedAt };
      }
      if (name === 'fallbackModels' && Array.isArray(row.value)) {
        const ids = row.value.filter(portableModel);
        if (ids.length > 0) out[name] = { value: ids, updatedAt: row.updatedAt };
      }
    }
    return out;
  }

  async applySettings(values: Partial<Record<ConfigSettingName, unknown>>): Promise<void> {
    if (typeof values.defaultModel === 'string') {
      await this.deps.preference.set(SETTING_KEYS.defaultModel, values.defaultModel as never);
    }
    if (Array.isArray(values.fallbackModels)) {
      const ids = values.fallbackModels.filter((id): id is string => typeof id === 'string');
      await this.deps.preference.set(SETTING_KEYS.fallbackModels, ids);
    }
    if (values.webSearch && typeof values.webSearch === 'object') {
      const web = values.webSearch as {
        searchKeywords?: unknown;
        fetchUrls?: unknown;
        overrides?: unknown;
      };
      // A provider this version does not know keeps the current choice.
      if (isWebSearchProvider(web.searchKeywords)) {
        await this.deps.preference.set(WEB_SEARCH_KEYS.searchKeywords, web.searchKeywords);
      }
      if (isWebSearchProvider(web.fetchUrls)) {
        await this.deps.preference.set(WEB_SEARCH_KEYS.fetchUrls, web.fetchUrls);
      }
      if (web.overrides && typeof web.overrides === 'object') {
        const known: WebSearchProviderOverrides = Object.fromEntries(
          Object.entries(web.overrides).filter(([id]) => isWebSearchProvider(id)),
        );
        await this.deps.preference.set(WEB_SEARCH_KEYS.overrides, known);
      }
    }
  }
}

/** Sets the provider and its models to the entry. */
async function applyOne(tx: Database, entry: ConfigProvider): Promise<void> {
  const fields = pick(entry.provider, PROVIDER_FIELDS);
  const values = {
    ...fields,
    apiKeys: Array.isArray(fields.apiKeys) ? fields.apiKeys : [],
    isEnabled: fields.isEnabled === true,
  } as Partial<typeof userProviderTable.$inferInsert>;
  const [existing] = await tx
    .select({ providerId: userProviderTable.providerId })
    .from(userProviderTable)
    .where(eq(userProviderTable.providerId, entry.providerId));
  if (existing) {
    await tx
      .update(userProviderTable)
      .set(values)
      .where(eq(userProviderTable.providerId, entry.providerId));
  } else {
    await insertWithOrderKey(
      tx,
      userProviderTable,
      {
        presetProviderId: null,
        ...values,
        providerId: entry.providerId,
        name: typeof fields.name === 'string' && fields.name ? fields.name : entry.providerId,
      },
      { pkColumn: userProviderTable.providerId },
    );
  }

  const wanted = new Set(entry.models.map((model) => model.modelId));
  const current = await tx
    .select({ modelId: userModelTable.modelId, isEnabled: userModelTable.isEnabled })
    .from(userModelTable)
    .where(eq(userModelTable.providerId, entry.providerId));
  const switchedOff = current.filter((model) => model.isEnabled && !wanted.has(model.modelId));
  if (switchedOff.length > 0) {
    await tx
      .update(userModelTable)
      .set({ isEnabled: false })
      .where(
        and(
          eq(userModelTable.providerId, entry.providerId),
          inArray(
            userModelTable.modelId,
            switchedOff.map((model) => model.modelId),
          ),
        ),
      );
  }
  const known = new Set(current.map((model) => model.modelId));
  for (const model of entry.models) {
    const modelValues = {
      ...pick(model, MODEL_FIELDS),
      isEnabled: true,
    } as Partial<typeof userModelTable.$inferInsert>;
    if (known.has(model.modelId)) {
      await tx
        .update(userModelTable)
        .set(modelValues)
        .where(
          and(
            eq(userModelTable.providerId, entry.providerId),
            eq(userModelTable.modelId, model.modelId),
          ),
        );
    } else {
      await insertWithOrderKey(
        tx,
        userModelTable,
        {
          ...modelValues,
          id: createUniqueModelId(entry.providerId, model.modelId),
          providerId: entry.providerId,
          modelId: model.modelId,
        },
        { pkColumn: userModelTable.id, scope: eq(userModelTable.providerId, entry.providerId) },
      );
    }
  }
}
