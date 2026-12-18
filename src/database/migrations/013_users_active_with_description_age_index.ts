import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`
    CREATE INDEX users_active_with_description_age_idx
    ON users (age)
    WHERE deleted_at IS NULL AND description IS NOT NULL
  `.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP INDEX users_active_with_description_age_idx`.execute(db);
}
