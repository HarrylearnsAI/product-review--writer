import fs from 'node:fs';
import pg from 'pg';
import EmbeddedPostgres from 'embedded-postgres';
import { config } from '../config.js';
import { runMigrations } from './migrate.js';

export type PgMode = 'embedded' | 'external';

let pool: pg.Pool | null = null;
let embedded: EmbeddedPostgres | null = null;
let pgMode: PgMode = 'external';

/**
 * Connects to PostgreSQL.
 * - If DATABASE_URL is set, uses that server.
 * - Otherwise starts a local embedded PostgreSQL cluster (no root required)
 *   persisted under packages/server/.pgdata.
 */
export async function initDb(log: (msg: string) => void = console.log): Promise<pg.Pool> {
  if (pool) return pool;

  if (config.databaseUrl) {
    pgMode = 'external';
    pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
    await pool.query('SELECT 1');
    log('[db] connected to external PostgreSQL (DATABASE_URL)');
  } else {
    pgMode = 'embedded';
    const { dir, port, user, password, database } = config.embeddedPg;
    fs.mkdirSync(dir, { recursive: true });

    embedded = new EmbeddedPostgres({
      databaseDir: dir,
      port,
      user,
      password,
      persistent: true,
      onLog: () => {},
      onError: (msg) => {
        const text = typeof msg === 'string' ? msg : String((msg as Error)?.message ?? msg);
        if (/FATAL|PANIC/.test(text)) log(`[embedded-pg] ${text}`);
      },
    });

    const initialized = fs.existsSync(`${dir}/PG_VERSION`);
    if (!initialized) {
      log('[db] initialising embedded PostgreSQL cluster (first run)…');
      await embedded.initialise();
    }

    try {
      await embedded.start();
      log(`[db] embedded PostgreSQL started on 127.0.0.1:${port}`);
    } catch (err) {
      // The cluster may already be running from a previous process; verify before failing.
      const probe = new pg.Client({ host: '127.0.0.1', port, user, password, database: 'postgres' });
      try {
        await probe.connect();
        await probe.end();
        log(`[db] reusing already-running embedded PostgreSQL on 127.0.0.1:${port}`);
      } catch {
        throw new Error(`Could not start embedded PostgreSQL: ${(err as Error).message}`);
      }
    }

    try {
      await embedded.createDatabase(database);
      log(`[db] created database ${database}`);
    } catch (err) {
      if (!/already exists/i.test(String((err as Error).message))) throw err;
    }

    pool = new pg.Pool({ host: '127.0.0.1', port, user, password, database, max: 10 });
    await pool.query('SELECT 1');
  }

  await runMigrations(pool, log);
  return pool;
}

export function getPool(): pg.Pool {
  if (!pool) throw new Error('Database not initialised. Call initDb() first.');
  return pool;
}

export function getPgMode(): PgMode {
  return pgMode;
}

export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
  }
  if (embedded) {
    await embedded.stop().catch(() => {});
    embedded = null;
  }
}
