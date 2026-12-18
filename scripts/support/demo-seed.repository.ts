import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '../../src/database/database.types';

export function runDemoSeedTransaction<T>(
  db: Kysely<Database>,
  work: (trx: Transaction<Database>) => Promise<T>,
) {
  return db.transaction().execute(async (trx) => {
    // Serialize repeated invocations so that they cannot create duplicates.
    await sql`SELECT pg_advisory_xact_lock(hashtext('transfer-hub:demo-seed'))`.execute(
      trx,
    );
    return work(trx);
  });
}
