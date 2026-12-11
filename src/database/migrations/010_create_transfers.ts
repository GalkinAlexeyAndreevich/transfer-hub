import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('transfers')
    .addColumn('idempotency_key', 'uuid', (col) => col.primaryKey())
    .addColumn('from_user_id', 'integer', (col) =>
      col.notNull().references('users.id'),
    )
    .addColumn('to_user_id', 'integer', (col) =>
      col.notNull().references('users.id'),
    )
    .addColumn('amount', sql`numeric(12,2)`, (col) => col.notNull())
    .addColumn('sender_balance_after', sql`numeric(12,2)`, (col) =>
      col.notNull(),
    )
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`statement_timestamp()`),
    )
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('transfers').execute();
}
