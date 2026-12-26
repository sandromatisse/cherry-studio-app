import { APP_CLIENT_NAME } from '@/shared/utils/matisseBuild';

/** Identifying headers attached to outbound AI-provider and web-search requests. */
export function defaultAppHeaders(): Record<string, string> {
  return {
    'User-Agent': `${APP_CLIENT_NAME}/1.0`,
    'X-App-Name': APP_CLIENT_NAME,
  };
}
