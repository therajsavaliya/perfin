// Phone-side copy of the signed-in user's data (IndexedDB).
//
// The cloud database is the real home of the data. This copy only lets the
// app open instantly and keep working without internet:
//   cache:<userId>   last known data for that user
//   outbox:<userId>  changes made offline, waiting to be uploaded
// Everything is stored per user and is removed when that user signs out,
// so one person's records never show up for another.
import type { FinanceData } from '../lib/types';
import type { ChangeSet } from './sync';

const DB_NAME = 'myfinance';
const STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbPromise: Promise<IDBDatabase> | null = null;
const db = () => (dbPromise ??= open());

async function get<T>(key: string): Promise<T | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

/** Write several keys in ONE transaction — all saved or none. */
async function putMany(entries: [string, unknown][], deletes: string[] = []): Promise<void> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const [k, v] of entries) store.put(v, k);
    for (const k of deletes) store.delete(k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Save aborted'));
  });
}

export const deviceCache = {
  loadData: (uid: string) => get<FinanceData>(`cache:${uid}`),
  loadOutbox: async (uid: string) => (await get<ChangeSet[]>(`outbox:${uid}`)) ?? [],
  /** Save the new data and the queue of changes together. */
  save: (uid: string, data: FinanceData, outbox: ChangeSet[]) =>
    putMany([
      [`cache:${uid}`, data],
      [`outbox:${uid}`, outbox],
    ]),
  saveOutbox: (uid: string, outbox: ChangeSet[]) => putMany([[`outbox:${uid}`, outbox]]),
  saveData: (uid: string, data: FinanceData) => putMany([[`cache:${uid}`, data]]),
  clearUser: (uid: string) => putMany([], [`cache:${uid}`, `outbox:${uid}`]),
  /** After phone records moved to the cloud: keep a backup, stop using the phone copy. */
  markPhoneImported: (data: FinanceData) => putMany([[`backup:phone-imported:${new Date().toISOString()}`, data]], ['cache:phone']),
};

/** Ask the browser not to clear MyFinance's offline copy when space is low. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    /* not supported */
  }
  return false;
}
