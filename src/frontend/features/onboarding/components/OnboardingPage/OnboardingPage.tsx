import { FirstUse, type FirstUseProps } from '@cherrystudio/ui/components';

import { useFocusedBackPress } from '@/frontend/appShell/navigation';
import { useStartupCoverVisible } from '@/frontend/appShell/startup';
import { useI18n } from '@/frontend/i18n';
import { APP_BRAND_NAME } from '@/shared/utils/matisseBuild';

type OnboardingPageProps = Omit<FirstUseProps, 'back' | 'brandName' | 'startupCoverVisible'> & {
  onBack?: () => void;
};

export function OnboardingPage({ onBack, ...props }: OnboardingPageProps) {
  const { t } = useI18n();
  const startupCoverVisible = useStartupCoverVisible();
  useFocusedBackPress(onBack ?? (() => {}), Boolean(onBack));
  return (
    <FirstUse
      {...props}
      brandName={APP_BRAND_NAME}
      startupCoverVisible={startupCoverVisible}
      back={
        onBack ? { label: t('common.back'), onPress: onBack, testID: 'onboarding-back' } : undefined
      }
    />
  );
}
