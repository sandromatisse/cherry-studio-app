/**
 * Matisse Studio builds (EXPO_PUBLIC_MATISSE_BUILD) leave every Cherry service out: no Cherry account,
 * subscriptions, cloud models, CherryIN or Cherry websites. Google sign-in replaces the account.
 */
export const IS_MATISSE_BUILD = process.env.EXPO_PUBLIC_MATISSE_BUILD === 'true';

/** Where the Matisse Studio phone app is published. */
export const MATISSE_APP_REPOSITORY = 'https://github.com/sandromatisse/cherry-studio-app';

/** The product name shown to people and to the services the app talks to. */
export const APP_BRAND_NAME = IS_MATISSE_BUILD ? 'Matisse Studio' : 'Cherry Studio';
/** The compact app name sent to AI providers and web search services. */
export const APP_CLIENT_NAME = IS_MATISSE_BUILD ? 'MatisseStudio' : 'CherryStudioMobile';
/** The app's public home page, sent to OAuth and AI-provider dashboards. */
export const APP_HOME_URL = IS_MATISSE_BUILD
  ? MATISSE_APP_REPOSITORY
  : 'https://github.com/CherryHQ/cherry-studio-app';
