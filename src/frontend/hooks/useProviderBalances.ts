import { useCallback, useEffect, useState } from 'react';

import { useBackendModule } from '@/frontend/data';
import type { ProviderBalance } from '@/shared/contracts/matisseBalance';

const PROVIDERS = [
  { id: 'deepseek', name: 'DeepSeek' },
  { id: 'openrouter', name: 'OpenRouter' },
] as const;

export type ProviderBalanceRow = {
  id: string;
  name: string;
  balance?: ProviderBalance;
  error?: string;
};

/** Reads the credit left on the providers that expose it; providers without a key are left out. */
export function useProviderBalances() {
  const balances = useBackendModule('matisseBalance');
  const [state, setState] = useState<{ loading: boolean; rows: ProviderBalanceRow[] }>({
    loading: true,
    rows: [],
  });

  const read = useCallback(async () => {
    const rows = await Promise.all(
      PROVIDERS.map(async ({ id, name }): Promise<ProviderBalanceRow | null> => {
        try {
          const balance = await balances.getBalance(id);
          return balance ? { id, name, balance } : null;
        } catch (error) {
          return { id, name, error: error instanceof Error ? error.message : String(error) };
        }
      }),
    );
    return rows.filter((row): row is ProviderBalanceRow => row !== null);
  }, [balances]);

  useEffect(() => {
    let current = true;
    void read().then((rows) => {
      if (current) setState({ loading: false, rows });
    });
    return () => {
      current = false;
    };
  }, [read]);

  const refresh = useCallback(() => {
    setState((previous) => ({ ...previous, loading: true }));
    void read().then((rows) => setState({ loading: false, rows }));
  }, [read]);

  return { ...state, refresh };
}
