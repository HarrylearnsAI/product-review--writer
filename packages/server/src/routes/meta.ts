import { Router } from 'express';
import { config, publicConfig } from '../config.js';
import { getPgMode, getPool } from '../db/index.js';

export const metaRouter = Router();

metaRouter.get('/health', async (_req, res) => {
  let dbOk = false;
  try {
    await getPool().query('SELECT 1');
    dbOk = true;
  } catch {
    dbOk = false;
  }
  res.json({
    ok: dbOk,
    db: dbOk ? 'up' : 'down',
    pgMode: getPgMode(),
    ...publicConfig(),
    time: new Date().toISOString(),
  });
});

metaRouter.get('/marketplaces', async (_req, res) => {
  const rows = await getPool().query(
    'SELECT code, name, domain_patterns, adapter, notes FROM marketplaces ORDER BY sort_order ASC',
  );
  res.json({
    marketplaces: rows.rows.map((row: any) => ({
      code: row.code,
      name: row.name,
      domains: row.domain_patterns,
      adapter: row.adapter,
      notes: row.notes,
      configured: Boolean(config.brightDataApiKey),
    })),
  });
});

metaRouter.get('/config', (_req, res) => {
  res.json({
    ...publicConfig(),
    userNoteMaxLength: config.userNoteMaxLength,
    tones: ['natural', 'friendly', 'concise'],
  });
});
