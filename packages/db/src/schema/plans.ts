import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, timestamps } from './columns';
import { planTypeEnum } from './enums';
import { organizations } from './organizations';

export const plans = pgTable(
  'plans',
  {
    id: id(),
    orgId: uuid()
      .notNull()
      .references(() => organizations.id),
    name: text().notNull(),
    priceFeninga: integer().notNull(),
    type: planTypeEnum().notNull(),
    length: integer().notNull(),
    validDays: integer(),
    archivedAt: instant(),
    ...timestamps,
  },
  (table) => [
    unique('plans_org_id_id_unique').on(table.orgId, table.id),
    index('plans_org_id_idx').on(table.orgId),
    uniqueIndex('plans_org_id_active_name_unique')
      .on(table.orgId, sql`lower(${table.name})`)
      .where(sql`${table.archivedAt} is null`),
    check('plans_price_not_negative', sql`${table.priceFeninga} >= 0`),
    check('plans_length_positive', sql`${table.length} > 0`),
    check(
      'plans_valid_days_for_visits',
      sql`(${table.type} = 'visits') = (${table.validDays} is not null)`,
    ),
    check(
      'plans_valid_days_range',
      sql`${table.validDays} is null or ${table.validDays} between 1 and 366`,
    ),
  ],
);
