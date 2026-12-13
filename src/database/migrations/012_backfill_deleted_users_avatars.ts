import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE avatars
    SET deleted_at = users.deleted_at
    FROM users
    WHERE users.id = avatars.user_id
      AND users.deleted_at IS NOT NULL
      AND avatars.deleted_at IS NULL
  `.execute(db);
}

export function down(): Promise<void> {
  return Promise.resolve();
}
