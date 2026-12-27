import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app';
import { createLogger, type Logger } from './logger';

const servers: { close: () => void }[] = [];
const dirs: string[] = [];
afterAll(() => {
  servers.forEach((s) => s.close());
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});

async function start(ping: () => Promise<unknown> = async () => 1) {
  const lines: Record<string, unknown>[] = [];
  const log: Logger = (level, event, data) => lines.push({ level, event, ...data });
  const server = createApp(ping, log).listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, lines };
}

const post = (url: string, body: string) =>
  fetch(`${url}/api/logs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

test('health is ok when the database answers', async () => {
  const { url } = await start();
  const res = await fetch(`${url}/api/health`);
  expect([res.status, await res.json()]).toEqual([200, { status: 'ok', database: 'up' }]);
});

test('health returns 503 and logs when the database fails', async () => {
  const { url, lines } = await start(async () => {
    throw new Error('connection refused');
  });
  const res = await fetch(`${url}/api/health`);
  expect(res.status).toBe(503);
  expect(lines[0]).toMatchObject({ level: 'error', event: 'database_down' });
});

test('requests are logged without their query string', async () => {
  const { url, lines } = await start();
  await fetch(`${url}/api/health?name=secret`);
  expect(lines[0]).toMatchObject({ event: 'request', path: '/api/health', status: 200 });
  expect(JSON.stringify(lines)).not.toContain('secret');
});

test('browser entries keep only known, shortened fields', async () => {
  const { url, lines } = await start();
  const entry = { level: 'error', event: 'browser_error', message: 'x'.repeat(900), studentName: 'secret' };
  const res = await post(url, JSON.stringify({ entries: [entry, { level: 'bogus' }] }));
  expect(res.status).toBe(204);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ level: 'error', event: 'browser_error', source: 'browser' });
  expect((lines[0].message as string).length).toBe(500);
  expect(JSON.stringify(lines)).not.toContain('secret');
});

test('a bad body is rejected and not copied into the log', async () => {
  const { url, lines } = await start();
  const res = await post(url, '{"secret');
  expect(res.status).toBe(400);
  expect(JSON.stringify(lines)).not.toContain('secret');
});

test('the logger writes JSON lines and deletes old files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'logs-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'app-2000-01-01.log'), 'old\n');
  createLogger(dir)('info', 'hello', { port: 1 });
  const files = readdirSync(dir);
  expect(files).toHaveLength(1);
  expect(JSON.parse(readFileSync(join(dir, files[0]), 'utf8'))).toMatchObject({ level: 'info', event: 'hello', port: 1 });
});
