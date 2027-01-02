// IndexedDB cache for school state and offline mutation queue for class registers and bus boarding marks.
import { ApiError } from '../auth';

const DB_NAME = 'mlimani_offline_sync_v1';
const DB_VERSION = 1;
const CACHE_STORE = 'cache';
const MUTATION_STORE = 'mutations';

export type OfflineMutationStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface RegisterSubmitMutation {
  id: string;
  accountKey: string;
  kind: 'register_submit';
  entityKey: string;
  label: string;
  createdAt: string;
  status: OfflineMutationStatus;
  error?: string;
  conflictDetail?: string;
  payload: {
    lessonId: string;
    date: string;
    period: string;
    subject: string;
    grade: number;
    stream: string;
    teacherId: string;
    teacherName: string;
    present: string[];
    late: string[];
    note: string;
  };
}

export interface RegisterChangeMutation {
  id: string;
  accountKey: string;
  kind: 'register_change';
  entityKey: string;
  label: string;
  createdAt: string;
  status: OfflineMutationStatus;
  error?: string;
  conflictDetail?: string;
  payload: {
    registerId: string;
    marks: Record<string, 'Present' | 'Absent' | 'Late'>;
    reason: string;
    note: string;
    expectedUpdatedAt: string | null;
  };
}

export interface TripMarkMutation {
  id: string;
  accountKey: string;
  kind: 'trip_mark';
  entityKey: string;
  label: string;
  createdAt: string;
  status: OfflineMutationStatus;
  error?: string;
  conflictDetail?: string;
  payload: {
    tripId: string;
    studentId: string;
    status: 'Waiting' | 'On bus' | 'Dropped off' | 'Not riding';
    expectedUpdatedAt: string | null;
  };
}

export type OfflineMutation = RegisterSubmitMutation | RegisterChangeMutation | TripMarkMutation;

export interface CachedSnapshot<T = unknown> {
  key: string;
  data: T;
  cachedAt: string;
}

// In-memory fallback when IndexedDB is unavailable (e.g., restricted private mode or SSR/tests).
const memoryCache = new Map<string, CachedSnapshot>();
const memoryMutations = new Map<string, OfflineMutation>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) {
          db.createObjectStore(CACHE_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(MUTATION_STORE)) {
          const store = db.createObjectStore(MUTATION_STORE, { keyPath: 'id' });
          store.createIndex('by_account', 'accountKey', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function isOfflineError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err instanceof ApiError) {
    return err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
  }
  return err instanceof TypeError;
}

export function newMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveCachedSnapshot<T>(accountKey: string, data: T): Promise<string> {
  const cachedAt = new Date().toISOString();
  const record: CachedSnapshot<T> = { key: accountKey, data, cachedAt };
  memoryCache.set(accountKey, record);

  const db = await openDb();
  if (!db) return cachedAt;
  try {
    const tx = db.transaction(CACHE_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(CACHE_STORE).put(record));
  } catch {
    // Keep memory fallback if IndexedDB write fails (e.g., quota exceeded).
  }
  return cachedAt;
}

export async function loadCachedSnapshot<T>(accountKey: string): Promise<CachedSnapshot<T> | null> {
  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const result = await requestToPromise<CachedSnapshot<T> | undefined>(
        tx.objectStore(CACHE_STORE).get(accountKey),
      );
      if (result) {
        memoryCache.set(accountKey, result);
        return result;
      }
    } catch {
      // Fall back to memory cache below.
    }
  }
  return (memoryCache.get(accountKey) as CachedSnapshot<T> | undefined) ?? null;
}

export async function listQueuedMutations(accountKey: string): Promise<OfflineMutation[]> {
  const sortByTime = (items: OfflineMutation[]) =>
    items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const db = await openDb();
  if (db) {
    try {
      const tx = db.transaction(MUTATION_STORE, 'readonly');
      const index = tx.objectStore(MUTATION_STORE).index('by_account');
      const rows = await requestToPromise<OfflineMutation[]>(index.getAll(accountKey));
      return sortByTime(rows);
    } catch {
      // Fall back to memory store below.
    }
  }
  return sortByTime([...memoryMutations.values()].filter((m) => m.accountKey === accountKey));
}

export async function putQueuedMutation(mutation: OfflineMutation): Promise<void> {
  memoryMutations.set(mutation.id, mutation);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(MUTATION_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(MUTATION_STORE).put(mutation));
  } catch {
    // Memory fallback already updated.
  }
}

export async function removeQueuedMutation(id: string): Promise<void> {
  memoryMutations.delete(id);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(MUTATION_STORE, 'readwrite');
    await requestToPromise(tx.objectStore(MUTATION_STORE).delete(id));
  } catch {
    // Ignore delete errors on fallback.
  }
}
