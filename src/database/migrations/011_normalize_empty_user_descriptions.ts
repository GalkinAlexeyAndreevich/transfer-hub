import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  // Match String.prototype.trim() regardless of the database locale.
  const whitespace =
    ' \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006' +
    '\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

  await sql`
    UPDATE users
    SET description = NULL
    WHERE btrim(description, ${whitespace}) = ''
  `.execute(db);
}

export function down(): Promise<void> {
  return Promise.resolve();
}
