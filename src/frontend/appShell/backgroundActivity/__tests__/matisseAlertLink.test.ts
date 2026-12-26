import type { DesktopConnection } from '@/shared/data/types/desktopConnection';

import { alertConnection, matisseAlertHref, readMatisseAlert } from '../matisseAlertLink';

const pc = (id: string, desktopIdentity?: string): DesktopConnection => ({
  alias: null,
  capabilities: [],
  configuredEndpoints: [],
  defaultName: id,
  ...(desktopIdentity ? { desktopIdentity } : {}),
  id,
  lastFetchedAt: null,
  name: id,
  status: 'paired',
});

const alertData = { tipo: 'completed', conversazione: 'agent', id: 'session-1', pc: 'pc-b' };

describe('readMatisseAlert', () => {
  it('reads the alert wherever Firebase delivered its data', () => {
    const expected = {
      conversationType: 'agent',
      conversationId: 'session-1',
      desktopIdentity: 'pc-b',
    };
    expect(readMatisseAlert({ content: { data: alertData } })).toEqual(expected);
    expect(readMatisseAlert({ content: { data: { body: JSON.stringify(alertData) } } })).toEqual(
      expected,
    );
    expect(
      readMatisseAlert({ content: { data: {} }, trigger: { remoteMessage: { data: alertData } } }),
    ).toEqual(expected);
  });

  it('ignores the app’s own task notifications and malformed alerts', () => {
    expect(
      readMatisseAlert({ content: { data: { owner: 'cherry-background-activity', url: 'x' } } }),
    ).toBeUndefined();
    expect(
      readMatisseAlert({ content: { data: { tipo: 'completed', conversazione: 'x', id: 's' } } }),
    ).toBeUndefined();
    expect(readMatisseAlert({ content: { data: { body: '{not json' } } })).toBeUndefined();
  });
});

describe('alertConnection', () => {
  it('picks the PC that sent the alert, or the only paired PC', () => {
    const alert = {
      conversationType: 'agent' as const,
      conversationId: 's',
      desktopIdentity: 'pc-b',
    };
    expect(alertConnection(alert, [pc('a', 'pc-a'), pc('b', 'pc-b')])?.id).toBe('b');
    expect(alertConnection(alert, [pc('only')])?.id).toBe('only');
    expect(alertConnection(alert, [pc('a', 'pc-a'), pc('c', 'pc-c')])).toBeUndefined();
    expect(alertConnection(alert, [])).toBeUndefined();
  });
});

describe('matisseAlertHref', () => {
  it('opens the Lavoro session on that PC, or the PC for a chat alert', () => {
    expect(
      matisseAlertHref({ conversationType: 'agent', conversationId: 'session-1' }, pc('b')),
    ).toEqual({ pathname: '/remote', params: { connectionId: 'b', sessionId: 'session-1' } });
    expect(
      matisseAlertHref({ conversationType: 'assistant', conversationId: 'topic-1' }, pc('b')),
    ).toEqual({ pathname: '/remote', params: { connectionId: 'b' } });
  });
});
