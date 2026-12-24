/** Matisse Studio: Google sign-in and conversation sync through the app's hidden Google Drive folder. */
export interface MatisseSyncReport {
  uploaded: number;
  downloaded: number;
  deletedRemote: number;
  trashedLocal: number;
  failed: number;
}

export interface MatisseSyncStatus {
  signedIn: boolean;
  email: string | null;
  name: string | null;
  syncing: boolean;
  lastSyncAt: number | null;
  lastReport: MatisseSyncReport | null;
  /** Short technical reason of the last failed attempt; null after a success. */
  lastError: string | null;
}

export interface MatisseSyncModule {
  getStatus(): MatisseSyncStatus;
  subscribe(listener: (status: MatisseSyncStatus) => void): () => void;
  /** Registers foreground and periodic sync once. Safe to call repeatedly. */
  start(): void;
  /** Resolves false when the user closes the Google account picker. */
  signIn(): Promise<boolean>;
  signOut(): Promise<void>;
  syncNow(): Promise<void>;
}
