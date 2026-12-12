import type { DbRunner } from '@frontbase/edge-infra';

// SQLite serializes the conditional INSERT itself. On Postgres, acquire a
// per-tenant lock before the statement takes its READ COMMITTED snapshot.
export async function withTeamSeats<T>(db: DbRunner, tenant: string, work: (tx: DbRunner) => Promise<T>): Promise<T> {
    if (db.dialect !== 'postgres') return work(db);
    if (!db.transaction) throw new Error('Team seats require transactional PostgreSQL');
    return db.transaction(async tx => {
        await tx.query('SELECT pg_advisory_xact_lock(hashtext(?))', ['team-seats:' + tenant]);
        return work(tx);
    });
}

export class TeamLimitError extends Error {}
