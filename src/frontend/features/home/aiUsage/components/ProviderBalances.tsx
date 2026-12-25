import { Section } from '@cherrystudio/ui/components';

import { useProviderBalances } from '@/frontend/hooks/useProviderBalances';
import { useI18n } from '@/frontend/i18n';
import { formatAiUsageCost } from '@/frontend/utils/aiUsage';

/** Money left on the provider accounts, read from the providers themselves. */
export function ProviderBalances() {
  const { t, format } = useI18n();
  const { loading, rows, refresh } = useProviderBalances();
  if (rows.length === 0) return null;
  return (
    <Section title={t('aiUsage.balance.title')} footer={t('aiUsage.balance.hint')}>
      {rows.map((row) => (
        <Section.Item
          key={row.id}
          label={row.name}
          description={
            row.error !== undefined
              ? t('aiUsage.balance.failed', { reason: row.error })
              : row.balance && row.balance.available && row.balance.amounts.length > 0
                ? row.balance.amounts
                    .map((amount) => formatAiUsageCost(amount.amount, amount.currency, format))
                    .join(' · ')
                : t('aiUsage.balance.empty')
          }
          testID={`ai-usage-balance-${row.id}`}
        />
      ))}
      <Section.Item
        disabled={loading}
        label={t('aiUsage.balance.refresh')}
        onPress={refresh}
        testID="ai-usage-balance-refresh"
      />
    </Section>
  );
}
