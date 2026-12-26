import {
  clearLastNotificationResponse,
  DEFAULT_ACTION_IDENTIFIER,
  useLastNotificationResponse,
} from 'expo-notifications';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';

import { useDesktopConnections } from '@/frontend/hooks/useDesktopConnections';

import { alertConnection, matisseAlertHref, readMatisseAlert } from './matisseAlertLink';

/**
 * Opens the conversation a tapped Matisse alert is about (sent by a paired PC through Firebase):
 * the Lavoro session on that PC, or the PC itself. Without a paired PC it opens device pairing.
 */
export function useMatisseAlertNavigation(): void {
  const router = useRouter();
  const navigationKey = useRootNavigationState()?.key;
  const response = useLastNotificationResponse();
  const { connections, isLoading } = useDesktopConnections();
  const open = useEffectEvent((href: Parameters<typeof router.navigate>[0]) =>
    router.navigate(href),
  );

  useEffect(() => {
    if (!navigationKey || !response || isLoading) return;
    if (response.actionIdentifier !== DEFAULT_ACTION_IDENTIFIER) return;
    const alert = readMatisseAlert(response.notification.request);
    if (!alert) return;
    clearLastNotificationResponse();
    const connection = alertConnection(alert, connections);
    open(connection ? matisseAlertHref(alert, connection) : '/settings/device-connections');
  }, [connections, isLoading, navigationKey, response]);
}
