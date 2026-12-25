import type { Api, AssistantMessage, AssistantMessageEvent, Model } from '@earendil-works/pi-ai';
import { AssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';

import { CLOUD_PROVIDER_ID } from '@/shared/contracts/cloud';

import type { RuntimeModel, RuntimeModelPreflight } from '../../types';
import { createPiDurableModels } from '../piDurableModels';
import { createFallbackChain, readFallbackModels } from '../piFallbackChain';
import type { PiModelResolution, PiRuntimeDependencies } from '../piModelTypes';
import { emptyAssistantMessage } from '../piStreamEvents';

const preflight: RuntimeModelPreflight = {
  contextWindow: 64_000,
  inputModalities: ['text'],
  maxInputTokens: 60_000,
  maxOutputTokens: 4_096,
  supportsTools: true,
};
const primary = { providerId: 'deepseek', modelId: 'deepseek-flash' };
const backup = { providerId: 'groq', modelId: 'llama-3.3-70b' };

function wire(target: RuntimeModel): Model<Api> {
  return {
    api: 'openai-completions',
    provider: target.providerId,
    id: target.modelId,
    name: target.modelId,
    baseUrl: `https://${target.providerId}.example/v1`,
    contextWindow: preflight.contextWindow,
    maxTokens: preflight.maxOutputTokens,
    input: ['text'],
    reasoning: false,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

function failure(model: Model<Api>, status: number, content: AssistantMessage['content'] = []) {
  return {
    ...emptyAssistantMessage(model),
    content,
    stopReason: 'error' as const,
    errorMessage: `HTTP ${status}`,
    diagnostics: [
      {
        type: 'provider_response_failure' as const,
        timestamp: 1,
        error: { message: `HTTP ${status}` },
        details: { status },
      },
    ],
  };
}

function stream(events: AssistantMessageEvent[]) {
  const s = new AssistantMessageEventStream();
  for (const event of events) s.push(event);
  s.end();
  return s;
}

function answer(model: Model<Api>, text: string): AssistantMessageEvent[] {
  const message: AssistantMessage = {
    ...emptyAssistantMessage(model),
    content: [{ type: 'text', text }],
    stopReason: 'stop',
  };
  return [
    { type: 'start', partial: emptyAssistantMessage(model) },
    { type: 'text_delta', contentIndex: 0, delta: text, partial: message },
    { type: 'done', reason: 'stop', message },
  ];
}

function bridge(
  behaviour: Record<string, (model: Model<Api>) => AssistantMessageEvent[]>,
  fallbacks: readonly RuntimeModel[] | undefined,
) {
  const resolveModel = jest.fn(async (target: RuntimeModel): Promise<PiModelResolution> => {
    const model = wire(target);
    return {
      model,
      streamFn: () => stream(behaviour[target.providerId](model)),
      defaultThinkingLevel: 'off',
      maxInputTokens: preflight.maxInputTokens,
      redactionValues: [],
      supportsTools: true,
      usageContext: {
        providerId: target.providerId,
        providerName: null,
        modelId: target.modelId,
        modelName: null,
        pricingSnapshot: null,
        trustProviderReportedCost: false,
        reportedCostCurrency: null,
        credentialReceipt: { attribution: 'unknown' },
      },
    };
  });
  const dependencies: PiRuntimeDependencies = {
    preflightModel: async () => preflight,
    resolveModel,
    ...(fallbacks ? { fallbackModels: () => fallbacks } : {}),
  };
  const models = createPiDurableModels(dependencies, async () => ({ maxOutputTokens: 512 }));
  return { ...models, resolveModel };
}

async function ask(b: ReturnType<typeof bridge>) {
  await b.registerModel(primary);
  const model = b.models.getModel(primary.providerId, primary.modelId);
  if (!model) throw new Error('Expected registered model');
  return b.models.completeSimple(model, {
    messages: [{ role: 'user', content: 'Ciao', timestamp: 1 }],
  });
}

describe('user fallback chain', () => {
  test('reads only valid model ids and keeps the selected model first without repeats', () => {
    expect(
      readFallbackModels(['groq::llama-3.3-70b', 'not-a-model', 'deepseek::deepseek-flash']),
    ).toEqual([backup, primary]);
    const chain = createFallbackChain(primary, [backup, primary, backup]);
    expect(chain?.plan.attempts.map((attempt) => attempt.modelId)).toEqual([
      'deepseek::deepseek-flash',
      'groq::llama-3.3-70b',
    ]);
    expect(createFallbackChain(primary, [primary])).toBeUndefined();
    expect(
      createFallbackChain(primary, [{ providerId: CLOUD_PROVIDER_ID, modelId: 'auto' }]),
    ).toBeUndefined();
  });

  test('sends the same request to the next model when the selected one runs out of credit', async () => {
    const b = bridge(
      {
        deepseek: (model) => [
          { type: 'start', partial: emptyAssistantMessage(model) },
          { type: 'error', reason: 'error', error: failure(model, 402) },
        ],
        groq: (model) => answer(model, 'Risposta dalla riserva'),
      },
      [backup],
    );
    const result = await ask(b);
    expect(result.stopReason).toBe('stop');
    expect(result.content).toEqual([{ type: 'text', text: 'Risposta dalla riserva' }]);
    expect(b.resolveModel.mock.calls.map(([target]) => target)).toEqual([primary, backup]);
  });

  test('keeps a started answer on its model and reports the error instead of switching', async () => {
    const b = bridge(
      {
        deepseek: (model) => [
          { type: 'start', partial: emptyAssistantMessage(model) },
          {
            type: 'error',
            reason: 'error',
            error: failure(model, 500, [{ type: 'text', text: 'Mezza risposta' }]),
          },
        ],
        groq: (model) => answer(model, 'Non deve arrivare'),
      },
      [backup],
    );
    const result = await ask(b);
    expect(result.stopReason).toBe('error');
    expect(b.resolveModel).toHaveBeenCalledTimes(1);
  });

  test('reports the last error when every model in the chain fails', async () => {
    const fails =
      (status: number) =>
      (model: Model<Api>): AssistantMessageEvent[] => [
        { type: 'start', partial: emptyAssistantMessage(model) },
        { type: 'error', reason: 'error', error: failure(model, status) },
      ];
    const b = bridge({ deepseek: fails(402), groq: fails(429) }, [backup]);
    const result = await ask(b);
    expect(result.stopReason).toBe('error');
    expect(result.errorMessage).toBe('HTTP 429');
    expect(b.resolveModel).toHaveBeenCalledTimes(2);
  });

  test('without a chain a failure stays on the selected model', async () => {
    const b = bridge(
      {
        deepseek: (model) => [
          { type: 'start', partial: emptyAssistantMessage(model) },
          { type: 'error', reason: 'error', error: failure(model, 402) },
        ],
        groq: (model) => answer(model, 'Non deve arrivare'),
      },
      undefined,
    );
    const result = await ask(b);
    expect(result.stopReason).toBe('error');
    expect(b.resolveModel).toHaveBeenCalledTimes(1);
  });
});
