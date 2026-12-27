import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

export type LogLevel = 'info' | 'warn' | 'error';
export type Logger = (level: LogLevel, event: string, data?: Record<string, unknown>) => void;

const KEEP_DAYS = 14;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const FILE_NAME = /^app-(\d{4}-\d{2}-\d{2})\.log$/;

// One JSON object per line, one file per day. Never log names, request bodies or passwords.
export function createLogger(dir: string): Logger {
  mkdirSync(dir, { recursive: true });

  const oldest = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const file of readdirSync(dir)) {
    const day = FILE_NAME.exec(file)?.[1];
    if (day && day < oldest) rmSync(join(dir, file));
  }

  return (level, event, data = {}) => {
    const time = new Date().toISOString();
    const file = join(dir, `app-${time.slice(0, 10)}.log`);
    try {
      // A runaway error loop must not fill the disk.
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_FILE_BYTES) return;
      appendFileSync(file, `${JSON.stringify({ ...data, time, level, event })}\n`);
    } catch (error) {
      console.error('Could not write to the log file:', error);
    }
    if (level === 'error') console.error(event, data);
  };
}
