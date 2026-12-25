import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERROR_CODES, LOCALES, MEMBER_STATUSES } from '@gym/shared';
import { describe, expect, it } from 'vitest';

type Messages = { [key: string]: string | Messages };

const MESSAGES_DIR = import.meta.dirname;

function load(file: string): Messages {
  return JSON.parse(readFileSync(join(MESSAGES_DIR, file), 'utf8')) as Messages;
}

function flatten(messages: Messages, prefix = ''): Map<string, string> {
  return new Map(
    Object.entries(messages).flatMap(([key, value]) =>
      typeof value === 'string'
        ? [[`${prefix}${key}`, value] as const]
        : [...flatten(value, `${prefix}${key}.`)],
    ),
  );
}

const files = readdirSync(MESSAGES_DIR).filter((file) => file.endsWith('.json'));
const byLocale = new Map(files.map((file) => [file.replace('.json', ''), flatten(load(file))]));
const reference = byLocale.get(LOCALES[0]) ?? new Map<string, string>();

describe('translation files', () => {
  it('has exactly one file per supported language', () => {
    expect([...byLocale.keys()].sort()).toEqual([...LOCALES].sort());
  });

  it.each(LOCALES)('%s has exactly the same keys as every other language', (locale) => {
    expect([...(byLocale.get(locale)?.keys() ?? [])].sort()).toEqual([...reference.keys()].sort());
  });

  it.each(LOCALES)('%s has no empty texts', (locale) => {
    const empty = [...(byLocale.get(locale) ?? [])].filter(([, text]) => text.trim() === '');
    expect(empty).toEqual([]);
  });

  it('translates every API error code, so the API never needs UI text', () => {
    const missing = ERROR_CODES.filter((code) => !reference.has(`errors.${code}`));
    expect(missing).toEqual([]);
  });

  it('names every member status and every language', () => {
    for (const status of MEMBER_STATUSES) {
      expect(reference.has(`statuses.${status}`)).toBe(true);
    }
    for (const locale of LOCALES) {
      expect(reference.has(`locales.${locale}`)).toBe(true);
    }
  });
});
