import { DEFAULT_LOCALE, localeSchema, type Locale } from '@gym/shared';

export const LOCALE_COOKIE = 'NEXT_LOCALE';
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

interface LocaleSources {
  cookie: string | undefined;
  acceptLanguage: string | null;
}

function preferredLanguages(acceptLanguage: string): string[] {
  return acceptLanguage
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const quality = params.find((param) => param.trim().startsWith('q='));
      return {
        language: tag.trim().toLowerCase().split('-')[0] ?? '',
        quality: quality ? Number(quality.trim().slice(2)) : 1,
        index,
      };
    })
    .filter(({ language, quality }) => language !== '' && quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map(({ language }) => language);
}

export function pickLocale({ cookie, acceptLanguage }: LocaleSources): Locale {
  const fromCookie = localeSchema.safeParse(cookie);
  if (fromCookie.success) {
    return fromCookie.data;
  }
  for (const language of preferredLanguages(acceptLanguage ?? '')) {
    const supported = localeSchema.safeParse(language);
    if (supported.success) {
      return supported.data;
    }
  }
  return DEFAULT_LOCALE;
}
