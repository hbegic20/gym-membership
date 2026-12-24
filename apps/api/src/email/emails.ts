import type { Locale } from '@gym/shared';
import bs from './messages/bs.json' with { type: 'json' };
import en from './messages/en.json' with { type: 'json' };

export interface EmailTemplates {
  signInCode: { subject: string; text: string };
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export const EMAIL_TEMPLATES: Record<Locale, EmailTemplates> = { bs, en };

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in values ? String(values[name]) : placeholder,
  );
}

export function signInCodeEmail(
  to: string,
  locale: Locale,
  code: string,
  validMinutes: number,
): EmailMessage {
  const template = EMAIL_TEMPLATES[locale].signInCode;
  return {
    to,
    subject: template.subject,
    text: fill(template.text, { code, minutes: validMinutes }),
  };
}
