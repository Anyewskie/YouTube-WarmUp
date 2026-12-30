import type { ActivityEvent, SavedVideo, SessionRecord, ViewRecord } from '../core/types.ts';

/** History that grows without limit lives in IndexedDB, so it is never loaded all at once. */
interface Stores {
  sessions: SessionRecord;
  views: ViewRecord;
  activity: ActivityEvent;
  saved: SavedVideo;
}
export type StoreName = keyof Stores;

const NAME = 'clippilot';
const VERSION = 1;
/** Each store's time index, used for newest-first reads. */
const TIME_FIELD = { sessions: 'startedAt', views: 'startedAt', activity: 'at', saved: 'savedAt' } as const;
export const STORE_NAMES = Object.keys(TIME_FIELD) as StoreName[];

let connection: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORE_NAMES) {
        const store = request.result.createObjectStore(name, { keyPath: 'id' });
        store.createIndex('time', TIME_FIELD[name]);
        store.createIndex('profile', ['profileId', TIME_FIELD[name]]);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      const forget = () => (connection = null);
      db.onversionchange = () => {
        db.close();
        forget();
      };
      db.onclose = forget;
      resolve(db);
    };
    request.onerror = () => {
      connection = null;
      reject(request.error);
    };
  });
  return connection;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function put<S extends StoreName>(name: S, value: Stores[S]): Promise<void> {
  const tx = (await open()).transaction(name, 'readwrite');
  tx.objectStore(name).put(value);
  await done(tx);
}

export async function get<S extends StoreName>(name: S, id: string): Promise<Stores[S] | undefined> {
  return result((await open()).transaction(name).objectStore(name).get(id));
}

export async function remove(name: StoreName, id: string): Promise<void> {
  const tx = (await open()).transaction(name, 'readwrite');
  tx.objectStore(name).delete(id);
  await done(tx);
}

export interface ListOptions {
  profileId?: string | null;
  /** Only records at or after this time. */
  since?: number;
  limit?: number;
}

function rangeFor({ profileId, since = 0 }: ListOptions): { index: string; range: IDBKeyRange } {
  return profileId
    ? { index: 'profile', range: IDBKeyRange.bound([profileId, since], [profileId, Infinity]) }
    : { index: 'time', range: IDBKeyRange.lowerBound(since) };
}

/** Newest first. */
export async function list<S extends StoreName>(name: S, options: ListOptions = {}): Promise<Stores[S][]> {
  const { index, range } = rangeFor(options);
  const source = (await open()).transaction(name).objectStore(name).index(index);
  const limit = options.limit ?? Infinity;
  return new Promise((resolve, reject) => {
    const rows: Stores[S][] = [];
    const request = source.openCursor(range, 'prev');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor || rows.length >= limit) return resolve(rows);
      rows.push(cursor.value as Stores[S]);
      cursor.continue();
    };
  });
}

export async function count(name: StoreName, options: ListOptions = {}): Promise<number> {
  const { index, range } = rangeFor(options);
  return result((await open()).transaction(name).objectStore(name).index(index).count(range));
}

/** Deletes one profile's history from every store in a single transaction. */
export async function deleteProfileHistory(profileId: string): Promise<void> {
  const tx = (await open()).transaction(STORE_NAMES, 'readwrite');
  const { index, range } = rangeFor({ profileId });
  for (const name of STORE_NAMES) {
    const request = tx.objectStore(name).index(index).openKeyCursor(range);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      tx.objectStore(name).delete(cursor.primaryKey);
      cursor.continue();
    };
  }
  await done(tx);
}

export async function clearAll(): Promise<void> {
  const tx = (await open()).transaction(STORE_NAMES, 'readwrite');
  for (const name of STORE_NAMES) tx.objectStore(name).clear();
  await done(tx);
}
