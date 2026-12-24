import { useSyncExternalStore } from 'react';

import { useBackendModule } from '@/frontend/data';
import type { MatisseSyncModule, MatisseSyncStatus } from '@/shared/contracts/matisseSync';

/** Live Google sign-in and sync status; subscribing also starts background sync. */
export function useMatisseSync(): { sync: MatisseSyncModule; status: MatisseSyncStatus } {
  const sync = useBackendModule('matisseSync');
  const status = useSyncExternalStore(
    (listener) => sync.subscribe(listener),
    () => sync.getStatus(),
  );
  return { sync, status };
}

/** Mounted once in the root layout so sync runs at launch and when the app returns to foreground. */
export function MatisseSyncBridge() {
  useMatisseSync();
  return null;
}
