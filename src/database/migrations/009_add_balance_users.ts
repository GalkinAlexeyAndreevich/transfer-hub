import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .alterTable('users')
    .addColumn('balance', sql`numeric(12,2)`, (col) =>
      col.notNull().defaultTo(sql`0.00`),
    )
    .execute();
  await db.schema
    .alterTable('users')
    .addCheckConstraint('users_balance_nonnegative', sql`balance >= 0`)
    .execute();

  await db.schema
    .alterTable('users')
    .addCheckConstraint('users_balance_not_nan', sql`balance <> 'NaN'::numeric`)
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('users').dropColumn('balance').execute();
}
