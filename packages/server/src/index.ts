import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { assertConfig, config } from './config.js';
import { closeDb, getPgMode, initDb } from './db/index.js';
import { AppError, errorMessage, errorStatus } from './lib/errors.js';
import { historyRouter } from './routes/history.js';
import { metaRouter } from './routes/meta.js';
import { reviewsRouter } from './routes/reviews.js';
import { scrapeRouter } from './routes/scrape.js';

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

async function main(): Promise<void> {
  for (const problem of assertConfig()) console.warn(`[config] ${problem}`);

  await initDb(log);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // CORS for API routes (Cordova WebView / separate web host). No cookies are used.
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Last-Event-ID');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api')) {
        log(`${req.method} ${req.originalUrl.split('?')[0]} -> ${res.statusCode} (${Date.now() - started}ms)`);
      }
    });
    next();
  });

  app.use('/api/scrape', scrapeRouter);
  app.use('/api/reviews', reviewsRouter);
  app.use('/api/history', historyRouter);
  app.use('/api', metaRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'API route not found.' } });
  });

  // Serve the built web app (single origin for production and Cordova content source).
  const indexHtml = path.join(config.webDistDir, 'index.html');
  const hasWebBuild = fs.existsSync(indexHtml);
  if (hasWebBuild) {
    app.use(express.static(config.webDistDir, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      if (req.accepts('html')) {
        res.sendFile(indexHtml);
        return;
      }
      next();
    });
  } else {
    log('[web] packages/web/dist not found — run "npm run build -w @review-writter/web" to serve the UI from this server (dev uses Vite on :5173).');
  }

  // Central error handler.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let status = errorStatus(err);
    let code = err instanceof AppError ? err.code : 'internal_error';
    let message = err instanceof AppError ? err.message : 'Something went wrong on the server.';
    let details = err instanceof AppError ? err.details : undefined;

    const bodyErrorType = (err as any)?.type;
    if (bodyErrorType === 'entity.parse.failed') {
      status = 400;
      code = 'invalid_json';
      message = 'Request body must be valid JSON.';
      details = undefined;
    } else if (bodyErrorType === 'entity.too.large') {
      status = 413;
      code = 'payload_too_large';
      message = 'Request body is too large.';
      details = undefined;
    }

    if (status >= 500) log(`[error] ${req.method} ${req.originalUrl.split('?')[0]}: ${errorMessage(err)}`);
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status).json({ error: { code, message, ...(details !== undefined ? { details } : {}) } });
  });

  const server = app.listen(config.port, config.host, () => {
    log(`Review Writer API listening on http://localhost:${config.port} (db: ${getPgMode()}, model: ${config.geminiModel})`);
    if (!hasWebBuild) log('Web dev UI: http://localhost:5173');
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`[shutdown] ${signal} received, closing…`);
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
