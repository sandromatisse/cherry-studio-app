import {
  type PhoneAlertDeps,
  registerForPhoneAlerts,
  unregisterFromPhoneAlerts,
} from '../phoneAlerts';

jest.mock('@/backend/services/http', () => ({ createHttpClient: () => ({ request: jest.fn() }) }));

const DAY = 24 * 60 * 60 * 1000;

function deps(overrides: Partial<PhoneAlertDeps> = {}) {
  const send = jest.fn<Promise<number>, Parameters<PhoneAlertDeps['send']>>(async () => 200);
  const getAccessToken = jest.fn(async (force: boolean) => (force ? 'fresh' : 'cached'));
  const value: PhoneAlertDeps = {
    getAccessToken,
    getDeviceToken: async () => 'fcm-1',
    deviceName: () => 'Pixel 9',
    now: () => 10 * DAY,
    send,
    ...overrides,
  };
  return { value, send, getAccessToken };
}

describe('registerForPhoneAlerts', () => {
  it('registers a new phone with its name under the signed-in account', async () => {
    const { value, send } = deps();

    await expect(registerForPhoneAlerts(value, 'sandro@example.com', null)).resolves.toEqual({
      token: 'fcm-1',
      email: 'sandro@example.com',
      at: 10 * DAY,
    });

    expect(send).toHaveBeenCalledWith('POST', 'cached', { token: 'fcm-1', nome: 'Pixel 9' });
  });

  it('does not repeat a recent registration but renews a changed or old one', async () => {
    const { value, send } = deps();
    const recent = { token: 'fcm-1', email: 'sandro@example.com', at: 10 * DAY - 1000 };

    await expect(registerForPhoneAlerts(value, 'sandro@example.com', recent)).resolves.toBe(recent);
    expect(send).not.toHaveBeenCalled();

    await registerForPhoneAlerts(value, 'sandro@example.com', { ...recent, token: 'fcm-old' });
    await registerForPhoneAlerts(value, 'sandro@example.com', { ...recent, at: 8 * DAY });
    await registerForPhoneAlerts(value, 'papa@example.com', recent);
    await registerForPhoneAlerts(value, 'sandro@example.com', recent, true);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('keeps the previous state when notifications are off or Firebase is missing', async () => {
    const { value, send } = deps({ getDeviceToken: async () => null });
    const previous = { token: 'fcm-1', email: 'sandro@example.com', at: 0 };

    await expect(registerForPhoneAlerts(value, 'sandro@example.com', previous)).resolves.toBe(
      previous,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('retries once with a fresh Google token and reports a refusal', async () => {
    const accepted = deps();
    accepted.send.mockImplementation(async (_method, token) => (token === 'fresh' ? 200 : 401));
    await expect(
      registerForPhoneAlerts(accepted.value, 'sandro@example.com', null),
    ).resolves.toEqual(expect.objectContaining({ token: 'fcm-1' }));
    expect(accepted.getAccessToken.mock.calls).toEqual([[false], [true]]);

    const refused = deps();
    refused.send.mockImplementation(async () => 401);
    await expect(registerForPhoneAlerts(refused.value, 'sandro@example.com', null)).rejects.toThrow(
      'The alert service answered 401',
    );
  });
});

describe('unregisterFromPhoneAlerts', () => {
  it('removes this phone from the account', async () => {
    const { value, send } = deps();

    await unregisterFromPhoneAlerts(value, { token: 'fcm-1', email: 'sandro@example.com', at: 0 });

    expect(send).toHaveBeenCalledWith('DELETE', 'cached', { token: 'fcm-1' });
  });
});
