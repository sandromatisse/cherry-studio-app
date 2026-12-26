import { remoteChatHref } from '@/frontend/appShell/navigation/chat';
import type { DesktopConnection } from '@/shared/data/types/desktopConnection';

/** A Matisse alert sent by a paired PC: which conversation on which PC it is about. */
export type MatisseAlert = {
  conversationType: 'agent' | 'assistant';
  conversationId: string;
  desktopIdentity?: string;
};

type NotificationRequestLike = { content: { data?: unknown }; trigger?: unknown };

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return undefined;
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/**
 * Reads the alert from a tapped notification. Firebase data can reach the app as the content data,
 * as a JSON `body` inside it, or only on the remote message of the trigger.
 */
export function readMatisseAlert(request: NotificationRequestLike): MatisseAlert | undefined {
  const content = asRecord(request.content.data);
  const remote = asRecord(asRecord(asRecord(request.trigger)?.remoteMessage)?.data);
  for (const data of [content, asRecord(content?.body), remote]) {
    if (!data || typeof data.tipo !== 'string') continue;
    const conversationType = data.conversazione;
    const conversationId = data.id;
    if (
      (conversationType !== 'agent' && conversationType !== 'assistant') ||
      typeof conversationId !== 'string' ||
      !conversationId
    )
      continue;
    return {
      conversationType,
      conversationId,
      ...(typeof data.pc === 'string' && data.pc ? { desktopIdentity: data.pc } : {}),
    };
  }
  return undefined;
}

/**
 * The paired PC an alert came from: the one with its identity, or the only paired PC when the alert
 * or the pairing predates identities.
 */
export function alertConnection(
  alert: MatisseAlert,
  connections: readonly DesktopConnection[],
): DesktopConnection | undefined {
  const byIdentity = alert.desktopIdentity
    ? connections.find((connection) => connection.desktopIdentity === alert.desktopIdentity)
    : undefined;
  return byIdentity ?? (connections.length === 1 ? connections[0] : undefined);
}

/** A Lavoro session opens in the remote chat; anything else opens that PC. */
export function matisseAlertHref(alert: MatisseAlert, connection: DesktopConnection) {
  return alert.conversationType === 'agent'
    ? remoteChatHref({ connectionId: connection.id, sessionId: alert.conversationId })
    : remoteChatHref({ connectionId: connection.id });
}
