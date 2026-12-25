/** Matisse Studio: the money left on a provider account, read from the provider itself. */
export interface ProviderBalanceAmount {
  currency: string;
  amount: number;
}

export interface ProviderBalance {
  providerId: string;
  /** False when the provider says the account cannot serve requests (no credit). */
  available: boolean;
  amounts: ProviderBalanceAmount[];
  checkedAt: number;
}

export interface MatisseBalanceModule {
  /** Providers whose balance can be read: DeepSeek and OpenRouter. */
  supports(providerId: string): boolean;
  /** Null when the provider has no API key; throws when the provider refuses the request. */
  getBalance(providerId: string): Promise<ProviderBalance | null>;
}
