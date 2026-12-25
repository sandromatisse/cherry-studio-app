import { CLOUD_PROVIDER_ID } from '@/shared/contracts/cloud';
import type { AutoModelAttempt, AutoModelTurnPlan } from '@/shared/contracts/cloudAutoRouter';
import {
  createUniqueModelId,
  isUniqueModelId,
  parseUniqueModelId,
} from '@/shared/data/types/model';

import type { RuntimeModel } from '../types';

export type PiFallbackChain = Readonly<{
  plan: AutoModelTurnPlan;
  targets: ReadonlyMap<string, RuntimeModel>;
}>;

/** Reads the stored fallback preference, ignoring entries that are not model ids. */
export function readFallbackModels(ids: readonly string[] | null | undefined): RuntimeModel[] {
  const models: RuntimeModel[] = [];
  for (const id of ids ?? []) {
    if (typeof id === 'string' && isUniqueModelId(id)) models.push(parseUniqueModelId(id));
  }
  return models;
}

/**
 * Builds the attempt order for a user fallback chain: the selected model first, then each
 * configured fallback once. Returns undefined when there is nothing to fall back to.
 */
export function createFallbackChain(
  primary: RuntimeModel,
  fallbacks: readonly RuntimeModel[],
): PiFallbackChain | undefined {
  if (primary.providerId === CLOUD_PROVIDER_ID) return undefined;
  const targets = new Map<string, RuntimeModel>();
  for (const target of [primary, ...fallbacks]) {
    if (!target.providerId || !target.modelId || target.providerId === CLOUD_PROVIDER_ID) continue;
    const key = createUniqueModelId(target.providerId, target.modelId);
    if (!targets.has(key)) targets.set(key, target);
  }
  if (targets.size < 2) return undefined;
  const attempts = [...targets.entries()].map(
    ([key, target], index): AutoModelAttempt => ({
      modelId: key,
      displayName: target.modelId,
      endpointType: 'openai-chat-completions',
      capabilities: [],
      contextWindow: 0,
      maxOutputTokens: 0,
      isFree: false,
      health: 'healthy',
      source: index === 0 ? 'strict' : 'fallback',
    }),
  );
  return {
    targets,
    plan: {
      attempts,
      version: 'local-fallback-chain',
      fallback: {
        max_attempts: attempts.length,
        retry_on_errors: [],
        only_before_first_token: true,
      },
      stickiness: { mode: 'none', reset_on_policy_revision_change: false },
      autoDisplayName: primary.modelId,
    },
  };
}
