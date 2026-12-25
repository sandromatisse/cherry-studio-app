import { MatisseBalanceRuntime, parseDeepseekBalance, parseOpenRouterBalance } from '..';

describe('provider balance', () => {
  test('reads the DeepSeek balance per currency', () => {
    expect(
      parseDeepseekBalance({
        is_available: true,
        balance_infos: [
          {
            currency: 'USD',
            total_balance: '4.82',
            granted_balance: '0.00',
            topped_up_balance: '4.82',
          },
          { currency: 'CNY', total_balance: 'n/d' },
        ],
      }),
    ).toEqual({ available: true, amounts: [{ currency: 'USD', amount: 4.82 }] });
    expect(parseDeepseekBalance({ is_available: false, balance_infos: [] })).toEqual({
      available: false,
      amounts: [],
    });
  });

  test('reads the OpenRouter credit left', () => {
    expect(parseOpenRouterBalance({ data: { total_credits: 10, total_usage: 2.5 } })).toEqual({
      available: true,
      amounts: [{ currency: 'USD', amount: 7.5 }],
    });
    expect(parseOpenRouterBalance({})).toEqual({ available: false, amounts: [] });
  });

  test('asks the provider with the stored key and reports refusals', async () => {
    const request = jest.fn(async () => ({
      status: 200,
      data: { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '1.50' }] },
    }));
    const runtime = new MatisseBalanceRuntime({
      apiKey: async () => ' sk-prova ',
      now: () => 7,
      request,
    });
    expect(runtime.supports('deepseek')).toBe(true);
    expect(runtime.supports('groq')).toBe(false);
    await expect(runtime.getBalance('deepseek')).resolves.toEqual({
      providerId: 'deepseek',
      available: true,
      amounts: [{ currency: 'USD', amount: 1.5 }],
      checkedAt: 7,
    });
    expect(request).toHaveBeenCalledWith('https://api.deepseek.com', '/user/balance', 'sk-prova');

    const noKey = new MatisseBalanceRuntime({ apiKey: async () => '', request });
    await expect(noKey.getBalance('deepseek')).resolves.toBeNull();
    const refused = new MatisseBalanceRuntime({
      apiKey: async () => 'sk-scaduta',
      request: async () => ({ status: 401, data: {} }),
    });
    await expect(refused.getBalance('deepseek')).rejects.toThrow('The provider answered 401');
  });
});
