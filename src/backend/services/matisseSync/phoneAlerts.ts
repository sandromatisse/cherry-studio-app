import { createHttpClient } from '@/backend/services/http';

/**
 * Matisse alert service on the GruppoUno Cloudflare account: the PC asks it to notify the phones
 * signed in with the same Google account (Firebase Cloud Messaging).
 */
export const MATISSE_PUSH_ORIGIN = 'https://centrale-avvisi.gruppouno.workers.dev';
/** A phone re-registers at least this often, so the service keeps it among the account's phones. */
const REFRESH_MS = 24 * 60 * 60 * 1000;

export interface PhoneAlertRegistration {
  token: string;
  email: string;
  at: number;
}

export interface PhoneAlertDeps {
  /** Google access token of the Matisse account; `true` forces a fresh one. */
  getAccessToken(forceRefresh: boolean): Promise<string>;
  /** Firebase device token, or null when notifications are off or Firebase is missing in this build. */
  getDeviceToken(): Promise<string | null>;
  deviceName(): string | null;
  now(): number;
  send(
    method: 'POST' | 'DELETE',
    accessToken: string,
    body: { token: string; nome?: string | null },
  ): Promise<number>;
}

/**
 * Registers this phone for PC alerts when it is new, changed or due. Returns the registration to
 * keep, or the previous one when nothing could be done.
 */
export async function registerForPhoneAlerts(
  deps: PhoneAlertDeps,
  email: string,
  previous: PhoneAlertRegistration | null,
  force = false,
): Promise<PhoneAlertRegistration | null> {
  const token = await deps.getDeviceToken();
  if (!token) return previous;
  const now = deps.now();
  if (
    !force &&
    previous?.token === token &&
    previous.email === email &&
    now - previous.at < REFRESH_MS
  )
    return previous;
  const status = await sendWithRefresh(deps, 'POST', { token, nome: deps.deviceName() });
  if (status < 200 || status >= 300) throw new Error(`The alert service answered ${status}`);
  return { token, email, at: now };
}

/** Stops alerts for this phone, before signing out of the account they belong to. */
export async function unregisterFromPhoneAlerts(
  deps: PhoneAlertDeps,
  registration: PhoneAlertRegistration,
): Promise<void> {
  await sendWithRefresh(deps, 'DELETE', { token: registration.token });
}

async function sendWithRefresh(
  deps: PhoneAlertDeps,
  method: 'POST' | 'DELETE',
  body: { token: string; nome?: string | null },
): Promise<number> {
  const status = await deps.send(method, await deps.getAccessToken(false), body);
  // An expired access token is refused once; a fresh one decides.
  return status === 401 ? deps.send(method, await deps.getAccessToken(true), body) : status;
}

const client = createHttpClient({ baseUrl: MATISSE_PUSH_ORIGIN, statusPolicy: 'all' });

/** Transport for the alert service, limited to its own origin. */
export async function sendToAlertService(
  method: 'POST' | 'DELETE',
  accessToken: string,
  body: { token: string; nome?: string | null },
): Promise<number> {
  const result = await client.request<unknown>({
    method,
    path: '/api/push/telefono',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
    redirect: 'error',
    responseType: 'json',
    timeoutMs: 20_000,
  });
  return result.status;
}
