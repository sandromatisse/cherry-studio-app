import { Typography } from '@cherrystudio/ui/components';
import { useState } from 'react';

import { useQuery } from '@/frontend/data';
import { useI18n } from '@/frontend/i18n';
import { formatAiUsageCost } from '@/frontend/utils/aiUsage';

const YEAR_MS = 365 * 86_400_000;

/** What this chat has cost so far, at list price, from the local usage ledger. */
export function SessionCost({ sessionId }: { sessionId: string }) {
  const { t, format } = useI18n();
  const [to] = useState(() => Date.now());
  const query = useQuery('/ai-usage-records/stats', {
    query: {
      sessionId,
      from: to - YEAR_MS,
      to,
      groupBy: 'model',
      metric: 'cost',
      currency: 'USD',
      limit: 1,
    },
  });
  const totals = query.data?.totals;
  if (!totals || totals.requestCount === 0) return null;
  return (
    <Typography.Caption testID="chat-session-cost">
      {t('chat.sessionCost.label', { cost: formatAiUsageCost(totals.totalCost, 'USD', format) })}
      {totals.unpricedRequestCount > 0 ? ` ${t('chat.sessionCost.unpriced')}` : ''}
    </Typography.Caption>
  );
}
