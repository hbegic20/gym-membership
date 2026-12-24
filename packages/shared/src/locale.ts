export const LOCALES = ['bs', 'en'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'bs';

export const DISPLAY_TIME_ZONE = 'Europe/Sarajevo';
