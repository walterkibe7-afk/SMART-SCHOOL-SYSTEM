// Hidden log: sends events and errors to the API, which writes them to logs/.
// Nothing is shown on screen. Never pass names, phone numbers or other personal data.
type Level = 'info' | 'warn' | 'error';

interface Entry {
  level: Level;
  event: string;
  at: string;
  path: string;
  role?: string;
  message?: string;
  stack?: string;
}

let queue: Entry[] = [];
let timer: number | undefined;

function flush() {
  window.clearTimeout(timer);
  timer = undefined;
  if (queue.length === 0) return;
  const entries = queue.splice(0, 20);
  // If the API is down the entries are dropped: logging must never break the app.
  fetch('/api/logs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entries }),
    keepalive: true,
  }).catch(() => {});
  if (queue.length > 0) timer = window.setTimeout(flush, 100);
}

export function log(level: Level, event: string, data: { role?: string; message?: string; stack?: string } = {}) {
  if (queue.length >= 100) return;
  queue.push({ ...data, level, event, at: new Date().toISOString(), path: location.pathname });
  timer ??= window.setTimeout(flush, 2000);
}

export function logError(event: string, error: unknown) {
  const e = error instanceof Error ? error : new Error(String(error));
  log('error', event, { message: e.message.slice(0, 500), stack: e.stack?.slice(0, 3000) });
}

export function startErrorLogging() {
  window.addEventListener('error', (e) => logError('browser_error', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError('unhandled_rejection', e.reason));
  window.addEventListener('pagehide', flush);
}
