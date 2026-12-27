import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Written only by the server. Never update or delete rows.
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    actor: text('actor').notNull(),
    role: text('role').notNull(),
    domain: text('domain').notNull(),
    action: text('action').notNull(),
    detail: text('detail').notNull(),
  },
  (table) => [index('audit_log_created_at_idx').on(table.createdAt)],
);
