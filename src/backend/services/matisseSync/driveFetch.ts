import { createHttpClient } from '@/backend/services/http';

import type { FetchLike } from './core';

const DRIVE_ORIGIN = 'https://www.googleapis.com';
const client = createHttpClient({ baseUrl: DRIVE_ORIGIN, statusPolicy: 'all' });

/** Fetch-shaped transport for the Drive client, limited to Google's API origin. */
export const driveFetch: FetchLike = async (input, init = {}) => {
  const url = new URL(input);
  if (url.origin !== DRIVE_ORIGIN) throw new Error(`Unexpected Drive destination ${url.origin}`);
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, name) => {
    headers[name] = value;
  });
  const query: Record<string, string[]> = Object.create(null);
  for (const [name, value] of url.searchParams) (query[name] ??= []).push(value);
  const method = (init.method ?? 'GET').toUpperCase();
  const base = {
    headers,
    path: url.pathname,
    query,
    redirect: 'error' as const,
    responseType: 'text' as const,
    maxResponseBytes: 64 * 1024 * 1024,
    timeoutMs: 60_000,
    signal: init.signal ?? undefined,
  };
  const result =
    method === 'GET'
      ? await client.request<string>({ ...base, method: 'GET' })
      : await client.request<string>({
          ...base,
          method: method === 'PATCH' ? 'PATCH' : 'POST',
          body: typeof init.body === 'string' ? init.body : '',
        });
  return new Response([204, 205, 304].includes(result.status) ? null : result.data, {
    status: result.status,
    headers: result.headers,
  });
};
