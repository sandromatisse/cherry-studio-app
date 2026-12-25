import {
  GoogleSignin,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import * as Device from 'expo-device';
import { File, Paths } from 'expo-file-system';
import { AppState, type AppStateStatus, Platform } from 'react-native';

import type { DbService } from '@/backend/data/db/DbService';
import type { PreferenceService } from '@/backend/data/PreferenceService';
import type { AgentService } from '@/backend/data/services/AgentService';
import { devicePermissions } from '@/backend/services/permissions';
import type {
  MatisseSyncModule,
  MatisseSyncReport,
  MatisseSyncStatus,
} from '@/shared/contracts/matisseSync';
import { loggerService } from '@/shared/core/logger/LoggerService';

import { type ConfigSyncState, runConfigSync } from './configSync';
import { DriveAppDataClient, runSync, type SyncRecord } from './core';
import { driveFetch } from './driveFetch';
import { MobileConfigStore } from './mobileConfigStore';
import { MobileSyncStore } from './mobileSyncStore';
import {
  type PhoneAlertDeps,
  type PhoneAlertRegistration,
  registerForPhoneAlerts,
  sendToAlertService,
  unregisterFromPhoneAlerts,
} from './phoneAlerts';

const logger = loggerService.withContext('MatisseSync');
const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const PERIODIC_MS = 5 * 60 * 1000;
const FOREGROUND_MIN_GAP_MS = 60 * 1000;

interface PersistedState {
  version: 1;
  records: Record<string, SyncRecord>;
  /** Agreement on providers, keys and default model, shared through the account. */
  config?: ConfigSyncState;
  inboxAgentId: string | null;
  email: string | null;
  name: string | null;
  lastSyncAt: number | null;
  lastReport: MatisseSyncReport | null;
  /** This phone's registration for alerts from the PC (Lavoro finished, approval needed). */
  alerts?: PhoneAlertRegistration | null;
}

const EMPTY: PersistedState = {
  version: 1,
  records: {},
  inboxAgentId: null,
  email: null,
  name: null,
  lastSyncAt: null,
  lastReport: null,
};

function stateFile(): File {
  return new File(Paths.document, 'matisse-sync', 'state.json');
}

export interface MatisseSyncRuntimeDeps {
  dbService: DbService;
  preference: Pick<PreferenceService, 'set'>;
  agents: Pick<AgentService, 'createTx'>;
  deleteSession(sessionId: string): Promise<void>;
  inboxAgentName(): string;
}

export class MatisseSyncRuntime implements MatisseSyncModule {
  private persisted: PersistedState = { ...EMPTY };
  private loaded: Promise<void> | null = null;
  private status: MatisseSyncStatus = {
    signedIn: false,
    email: null,
    name: null,
    syncing: false,
    lastSyncAt: null,
    lastReport: null,
    lastError: null,
  };
  private readonly listeners = new Set<(status: MatisseSyncStatus) => void>();
  private running: Promise<void> | null = null;
  private started = false;
  private configured = false;
  private lastToken: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pushTokenSubscription: { remove(): void } | null = null;
  private appStateSubscription: { remove(): void } | null = null;
  private abort: AbortController | null = null;

  constructor(private readonly deps: MatisseSyncRuntimeDeps) {}

  getStatus(): MatisseSyncStatus {
    return this.status;
  }

  /** The app shell subscribes once at launch, which also starts background sync. */
  subscribe(listener: (status: MatisseSyncStatus) => void): () => void {
    this.start();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  hasPendingStorageWork(): boolean {
    return this.running !== null;
  }

  private emit(patch: Partial<MatisseSyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener(this.status);
  }

  private configure(): void {
    if (this.configured) return;
    GoogleSignin.configure({ scopes: [DRIVE_APPDATA_SCOPE] });
    this.configured = true;
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const file = stateFile();
        if (file.exists)
          this.persisted = { ...EMPTY, ...(JSON.parse(await file.text()) as PersistedState) };
      } catch (error) {
        logger.warn('Sync state unreadable, starting fresh', error as Error);
        this.persisted = { ...EMPTY };
      }
      this.emit({
        signedIn: this.persisted.email !== null,
        email: this.persisted.email,
        name: this.persisted.name,
        lastSyncAt: this.persisted.lastSyncAt,
        lastReport: this.persisted.lastReport,
      });
    })();
    return this.loaded;
  }

  private async save(): Promise<void> {
    const destination = stateFile();
    destination.parentDirectory.create({ intermediates: true, idempotent: true });
    const temporary = new File(destination.parentDirectory, 'state.json.tmp');
    temporary.create({ overwrite: true });
    await temporary.write(JSON.stringify(this.persisted));
    await temporary.move(destination, { overwrite: true });
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.configure();
    void this.load().then(() => {
      if (!this.persisted.email) return;
      setTimeout(() => void this.syncNow().catch(() => {}), 5_000);
    });
    this.appStateSubscription = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next !== 'active' || !this.persisted.email) return;
      if (
        this.persisted.lastSyncAt &&
        Date.now() - this.persisted.lastSyncAt < FOREGROUND_MIN_GAP_MS
      )
        return;
      void this.syncNow().catch(() => {});
    });
    this.timer = setInterval(() => {
      if (AppState.currentState === 'active' && this.persisted.email)
        void this.syncNow().catch(() => {});
    }, PERIODIC_MS);
    try {
      this.pushTokenSubscription =
        this.notifications()?.addPushTokenListener(() => void this.refreshPhoneAlerts(true)) ??
        null;
    } catch (error) {
      logger.warn('Push token updates unavailable', error as Error);
    }
  }

  private notifications(): typeof import('expo-notifications') | null {
    if (Platform.OS !== 'android') return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy native-module load
    return require('expo-notifications') as typeof import('expo-notifications');
  }

  private phoneAlertDeps(): PhoneAlertDeps {
    return {
      getAccessToken: (force) => this.accessToken(force),
      getDeviceToken: async () => {
        const notifications = this.notifications();
        if (!notifications) return null;
        let permission = await notifications.getPermissionsAsync();
        if (!permission.granted && permission.canAskAgain) {
          await devicePermissions.requestNotificationPermissionIfUndetermined(() => true);
          permission = await notifications.getPermissionsAsync();
        }
        if (!permission.granted) return null;
        try {
          const { data } = await notifications.getDevicePushTokenAsync();
          return typeof data === 'string' && data ? data : null;
        } catch (error) {
          // Builds without the Firebase configuration cannot receive alerts.
          logger.warn('Firebase device token unavailable', error as Error);
          return null;
        }
      },
      deviceName: () => Device.modelName,
      now: () => Date.now(),
      send: sendToAlertService,
    };
  }

  /** Keeps this phone registered for alerts from the PC of the same Google account. */
  private async refreshPhoneAlerts(force = false): Promise<void> {
    const email = this.persisted.email;
    if (!email) return;
    try {
      const previous = this.persisted.alerts ?? null;
      const next = await registerForPhoneAlerts(this.phoneAlertDeps(), email, previous, force);
      if (next !== previous && this.persisted.email === email) {
        this.persisted.alerts = next;
        await this.save();
      }
    } catch (error) {
      logger.warn('Phone alert registration failed', error as Error);
    }
  }

  async signIn(): Promise<boolean> {
    this.configure();
    await this.load();
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type !== 'success') return false;
    const { user, scopes } = response.data;
    if (!scopes.includes(DRIVE_APPDATA_SCOPE)) {
      const added = await GoogleSignin.addScopes({ scopes: [DRIVE_APPDATA_SCOPE] });
      if (!added || added.type !== 'success') return false;
    }
    if (this.persisted.email && this.persisted.email !== user.email) {
      // Another account: its Drive folder is different, so the old sync records no longer apply.
      this.persisted = { ...EMPTY, inboxAgentId: this.persisted.inboxAgentId };
    }
    this.persisted.email = user.email;
    this.persisted.name = user.name;
    await this.save();
    this.emit({ signedIn: true, email: user.email, name: user.name, lastError: null });
    void this.syncNow().catch(() => {});
    return true;
  }

  async signOut(): Promise<void> {
    this.abort?.abort();
    await this.running?.catch(() => {});
    const alerts = this.persisted.alerts;
    if (alerts) {
      try {
        await unregisterFromPhoneAlerts(this.phoneAlertDeps(), alerts);
      } catch (error) {
        logger.warn('Could not stop PC alerts for this phone', error as Error);
      }
    }
    try {
      await GoogleSignin.signOut();
    } catch (error) {
      logger.warn('Google sign-out failed', error as Error);
    }
    this.persisted = { ...EMPTY, inboxAgentId: this.persisted.inboxAgentId };
    await this.save();
    this.lastToken = null;
    this.emit({
      signedIn: false,
      email: null,
      name: null,
      lastSyncAt: null,
      lastReport: null,
      lastError: null,
    });
  }

  private async accessToken(forceRefresh: boolean): Promise<string> {
    if (forceRefresh && this.lastToken) await GoogleSignin.clearCachedAccessToken(this.lastToken);
    if (!GoogleSignin.getCurrentUser()) {
      const silent = await GoogleSignin.signInSilently();
      if (silent.type !== 'success') throw new Error('sign-in-required');
    }
    const { accessToken } = await GoogleSignin.getTokens();
    this.lastToken = accessToken;
    return accessToken;
  }

  syncNow(): Promise<void> {
    this.running ??= this.runOnce().finally(() => {
      this.running = null;
      this.abort = null;
    });
    return this.running;
  }

  private async runOnce(): Promise<void> {
    this.configure();
    await this.load();
    if (!this.persisted.email) return;
    const abort = new AbortController();
    this.abort = abort;
    this.emit({ syncing: true });
    try {
      const drive = new DriveAppDataClient((force) => this.accessToken(force), driveFetch);
      // Keys and providers first, so a new phone can answer before its chats arrive.
      try {
        const config: ConfigSyncState = this.persisted.config ?? { items: {} };
        const result = await runConfigSync({
          drive,
          store: new MobileConfigStore({
            dbService: this.deps.dbService,
            preference: this.deps.preference,
          }),
          state: config,
          origin: 'android',
        });
        this.persisted.config = config;
        if (result.applied || result.removed || result.uploaded)
          logger.info('Settings synced', { ...result });
      } catch (error) {
        if (abort.signal.aborted) throw error;
        logger.warn('Settings sync failed', error as Error);
      }
      const store = new MobileSyncStore({
        dbService: this.deps.dbService,
        agents: this.deps.agents,
        deleteSession: this.deps.deleteSession,
        getInboxAgentId: () => this.persisted.inboxAgentId,
        setInboxAgentId: async (id) => {
          this.persisted.inboxAgentId = id;
          await this.save();
        },
        inboxAgentName: this.deps.inboxAgentName(),
      });
      const report = await runSync({
        drive,
        store,
        origin: 'android',
        signal: abort.signal,
        state: {
          load: async () => ({ version: 1, records: { ...this.persisted.records } }),
          save: async (state) => {
            this.persisted.records = state.records;
          },
        },
        onError: (sessionId, error) =>
          logger.warn('Conversation sync failed', { sessionId, error: String(error) }),
      });
      this.persisted.lastSyncAt = Date.now();
      this.persisted.lastReport = report;
      await this.save();
      void this.refreshPhoneAlerts();
      this.emit({
        syncing: false,
        lastSyncAt: this.persisted.lastSyncAt,
        lastReport: report,
        lastError: null,
      });
    } catch (error) {
      const signInRequired =
        (error instanceof Error && error.message === 'sign-in-required') ||
        (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_REQUIRED);
      logger.warn('Matisse sync failed', error as Error);
      this.emit({
        syncing: false,
        lastError: signInRequired
          ? 'sign-in-required'
          : error instanceof Error
            ? error.message
            : String(error),
      });
      if (!abort.signal.aborted) throw error;
    }
  }

  async dispose(): Promise<void> {
    this.abort?.abort();
    await this.running?.catch(() => {});
    if (this.timer) clearInterval(this.timer);
    this.appStateSubscription?.remove();
    this.pushTokenSubscription?.remove();
    this.started = false;
  }
}
