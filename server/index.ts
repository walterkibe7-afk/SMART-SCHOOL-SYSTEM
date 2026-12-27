import { join } from 'node:path';
import { createApp } from './app';
import { sql } from './db/client';
import { createLogger } from './logger';

const port = Number(process.env.API_PORT ?? 3001);
const log = createLogger(process.env.LOG_DIR ?? join(import.meta.dirname, '..', 'logs'));

process.on('uncaughtException', (error) => {
  log('error', 'server_crash', { message: error.message, stack: error.stack });
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  log('error', 'unhandled_rejection', { message: String(reason) });
});

const app = createApp(() => sql`select 1`, log);

app.listen(port, '127.0.0.1', (error?: Error) => {
  if (error) {
    log('error', 'server_start_failed', { message: error.message });
    process.exit(1);
  }
  log('info', 'server_started', { port });
  console.log(`API listening on http://127.0.0.1:${port}`);
});
