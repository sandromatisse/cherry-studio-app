import type { DirectEndpoint, RemoteCapability } from '@cherrystudio/remote-protocol';

export type DesktopConnectionStatus = 'needs-repair' | 'paired';

export type DesktopConnection = {
  alias: string | null;
  configuredEndpoints: DirectEndpoint[];
  capabilities: RemoteCapability[];
  defaultName: string;
  /** The paired PC's remote-access identity; Matisse alerts from that PC carry it. */
  desktopIdentity?: string;
  id: string;
  lastFetchedAt: number | null;
  name: string;
  status: DesktopConnectionStatus;
};
