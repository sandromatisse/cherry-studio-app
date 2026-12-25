import { createHttpClient } from '@/backend/services/http';
import type {
  MatisseBalanceModule,
  ProviderBalance,
  ProviderBalanceAmount,
} from '@/shared/contracts/matisseBalance';

type Source = Readonly<{
  origin: string;
  path: string;
  parse(body: unknown): Pick<ProviderBalance, 'available' | 'amounts'>;
}>;

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
};

/** DeepSeek: GET /user/balance, one entry per currency the account was topped up in. */
export function parseDeepseekBalance(
  body: unknown,
): Pick<ProviderBalance, 'available' | 'amounts'> {
  const data = body as {
    is_available?: unknown;
    balance_infos?: { currency?: unknown; total_balance?: unknown }[];
  };
  const amounts: ProviderBalanceAmount[] = [];
  for (const info of Array.isArray(data?.balance_infos) ? data.balance_infos : []) {
    const amount = toNumber(info?.total_balance);
    if (typeof info?.currency === 'string' && amount !== null)
      amounts.push({ currency: info.currency, amount });
  }
  return { available: data?.is_available === true, amounts };
}

/** OpenRouter: GET /api/v1/credits, credits bought minus credits used, in US dollars. */
export function parseOpenRouterBalance(
  body: unknown,
): Pick<ProviderBalance, 'available' | 'amounts'> {
  const data = (body as { data?: { total_credits?: unknown; total_usage?: unknown } })?.data;
  const credits = toNumber(data?.total_credits);
  const usage = toNumber(data?.total_usage);
  if (credits === null || usage === null) return { available: false, amounts: [] };
  const amount = Math.round((credits - usage) * 10_000) / 10_000;
  return { available: amount > 0, amounts: [{ currency: 'USD', amount }] };
}

const SOURCES: Record<string, Source> = {
  deepseek: {
    origin: 'https://api.deepseek.com',
    path: '/user/balance',
    parse: parseDeepseekBalance,
  },
  openrouter: {
    origin: 'https://openrouter.ai',
    path: '/api/v1/credits',
    parse: parseOpenRouterBalance,
  },
};

export class MatisseBalanceRuntime implements MatisseBalanceModule {
  constructor(
    private readonly deps: {
      apiKey(providerId: string): Promise<string>;
      now?: () => number;
      request?: (
        origin: string,
        path: string,
        apiKey: string,
      ) => Promise<{ status: number; data: unknown }>;
    },
  ) {}

  supports(providerId: string): boolean {
    return Object.hasOwn(SOURCES, providerId);
  }

  async getBalance(providerId: string): Promise<ProviderBalance | null> {
    const source = SOURCES[providerId];
    if (!source) throw new Error(`Balance is not available for ${providerId}`);
    const apiKey = (await this.deps.apiKey(providerId).catch(() => '')).trim();
    if (!apiKey) return null;
    const response = await (this.deps.request ?? requestBalance)(
      source.origin,
      source.path,
      apiKey,
    );
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`The provider answered ${response.status}`);
    }
    return { providerId, ...source.parse(response.data), checkedAt: (this.deps.now ?? Date.now)() };
  }
}

async function requestBalance(origin: string, path: string, apiKey: string) {
  const client = createHttpClient({ baseUrl: origin, statusPolicy: 'all' });
  const result = await client.request<unknown>({
    method: 'GET',
    path,
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    redirect: 'error',
    responseType: 'json',
    timeoutMs: 20_000,
  });
  return { status: result.status, data: result.data };
}
