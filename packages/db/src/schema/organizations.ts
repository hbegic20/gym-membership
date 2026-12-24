import { DEFAULT_LOCALE, DISPLAY_TIME_ZONE } from '@gym/shared';
import { sql } from 'drizzle-orm';
import { check, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';
import { localeEnum } from './enums';

export interface OrganizationSettings {
  graceDays: number;
  capacity: number | null;
  rulesVersion: number;
}

export const DEFAULT_ORGANIZATION_SETTINGS: OrganizationSettings = {
  graceDays: 3,
  capacity: null,
  rulesVersion: 1,
};

export const organizations = pgTable(
  'organizations',
  {
    id: id(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    timeZone: text().notNull().default(DISPLAY_TIME_ZONE),
    defaultLocale: localeEnum().notNull().default(DEFAULT_LOCALE),
    settings: jsonb()
      .$type<OrganizationSettings>()
      .notNull()
      .default(DEFAULT_ORGANIZATION_SETTINGS),
    nextMemberNumber: integer().notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check('organizations_slug_format', sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check('organizations_next_member_number_positive', sql`${table.nextMemberNumber} > 0`),
  ],
);
