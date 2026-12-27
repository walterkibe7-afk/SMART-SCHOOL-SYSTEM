import express, { type ErrorRequestHandler } from 'express';
import type { Logger } from './logger';

const CLIENT_LEVELS = new Set(['info', 'warn', 'error']);
const MAX_ENTRIES = 50;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);

export function createApp(pingDatabase: () => Promise<unknown>, log: Logger) {
  const app = express();
  app.disable('x-powered-by');

  // One line per request. The query string is left out: it can hold personal data.
  app.use((req, res, next) => {
    const started = performance.now();
    const path = req.path;
    res.on('finish', () => {
      if (path === '/api/logs' && res.statusCode < 400) return;
      log(res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info', 'request', {
        method: req.method,
        path,
        status: res.statusCode,
        ms: Math.round(performance.now() - started),
      });
    });
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await pingDatabase();
      res.json({ status: 'ok', database: 'up' });
    } catch (error) {
      log('error', 'database_down', { message: String(error) });
      res.status(503).json({ status: 'error', database: 'down' });
    }
  });

  // Events and errors sent by the browser. Anyone who can reach the app can post here,
  // so only known fields are kept and each one is cut to a fixed length.
  app.post('/api/logs', (req, res) => {
    const entries: unknown = req.body?.entries;
    if (!Array.isArray(entries)) {
      res.status(400).json({ error: 'entries must be a list' });
      return;
    }
    for (const entry of entries.slice(0, MAX_ENTRIES)) {
      const event = text(entry?.event, 80);
      if (!event) continue;
      log(CLIENT_LEVELS.has(entry.level) ? entry.level : 'info', event, {
        source: 'browser',
        at: text(entry.at, 30),
        path: text(entry.path, 200),
        role: text(entry.role, 40),
        message: text(entry.message, 500),
        stack: text(entry.stack, 3000),
      });
    }
    res.status(204).end();
  });

  const onError: ErrorRequestHandler = (error, req, res, _next) => {
    const status = Number(error?.status) || 500;
    log(status >= 500 ? 'error' : 'warn', 'request_failed', {
      method: req.method,
      path: req.path,
      // Parse errors quote the request body, so keep only their type.
      message: status >= 500 ? String(error?.message) : text(error?.type, 80),
      stack: status >= 500 ? text(error?.stack, 3000) : undefined,
    });
    res.status(status).json({ error: status >= 500 ? 'Server error' : 'Bad request' });
  };
  app.use(onError);

  return app;
}
