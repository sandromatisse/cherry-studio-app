import { Button, Section, Typography, useToast } from '@cherrystudio/ui/components';
import { useState } from 'react';

import { useI18n } from '@/frontend/i18n';

import { SettingsScrollPage } from '../components/SettingsScrollPage';
import { useMatisseSync } from './useMatisseSync';

/** Google account and conversation sync between this phone and Matisse Studio on the PC. */
export function MatisseSyncScreen() {
  const { t, format } = useI18n();
  const { toast } = useToast();
  const { sync, status } = useMatisseSync();
  const [signingIn, setSigningIn] = useState(false);
  const dateFormatter = format.dateFormatter({ dateStyle: 'medium', timeStyle: 'short' });

  const signIn = async () => {
    setSigningIn(true);
    try {
      await sync.signIn();
    } catch (error) {
      toast.show({
        label: t('matisseSync.signInFailed', {
          reason: error instanceof Error ? error.message : String(error),
        }),
        variant: 'danger',
      });
    } finally {
      setSigningIn(false);
    }
  };
  const syncNow = () => {
    void sync.syncNow().catch(() => {
      /* The status shows the reason. */
    });
  };

  const report = status.lastReport;
  const lastSync = status.lastSyncAt
    ? t('matisseSync.lastSync', { date: dateFormatter.format(new Date(status.lastSyncAt)) })
    : t('matisseSync.never');
  const error =
    status.lastError === 'sign-in-required'
      ? t('matisseSync.signInAgain')
      : status.lastError
        ? t('matisseSync.error', { reason: status.lastError })
        : null;

  return (
    <SettingsScrollPage gap="section" headerProps={{ title: t('matisseSync.title') }}>
      <Section title={t('matisseSync.account')} footer={t('matisseSync.footer')}>
        {status.signedIn ? (
          <>
            <Section.Item
              label={status.name || status.email || ''}
              description={status.email ?? undefined}
              showChevron={false}
            />
            <Section.Item
              label={t('matisseSync.signOut')}
              onPress={() => void sync.signOut()}
              showChevron={false}
              disabled={status.syncing}
              testID="matisse-sync-sign-out"
            />
          </>
        ) : (
          <Section.Item
            label={t('matisseSync.notSignedIn')}
            description={t('matisseSync.signInHint')}
            showChevron={false}
          />
        )}
      </Section>
      {status.signedIn ? (
        <Section title={t('matisseSync.syncTitle')} footer={error ?? undefined}>
          <Section.Item
            label={lastSync}
            description={report ? t('matisseSync.report', report) : undefined}
            showChevron={false}
          />
        </Section>
      ) : null}
      {status.signedIn ? (
        <Button
          loading={status.syncing}
          disabled={status.syncing}
          onPress={syncNow}
          testID="matisse-sync-now"
        >
          {t('matisseSync.syncNow')}
        </Button>
      ) : (
        <Button
          loading={signingIn}
          disabled={signingIn}
          onPress={() => void signIn()}
          testID="matisse-sync-sign-in"
        >
          {t('matisseSync.signIn')}
        </Button>
      )}
      {status.signedIn ? null : (
        <Typography.Description tone="muted">{t('matisseSync.privacy')}</Typography.Description>
      )}
    </SettingsScrollPage>
  );
}
