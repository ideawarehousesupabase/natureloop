import { getFirebase } from '@/firebase/config';
import type { DataStore } from './DataStore';
import { FirestoreStore } from './firestoreStore';
import { LocalStorageStore } from './localStorageStore';

const DATA_PROVIDER = import.meta.env.VITE_DATA_PROVIDER || 'local';

let instance: DataStore | null = null;

/** Returns the active DataStore: Cloud Firestore ("firebase") or browser storage ("local"). */
export function getDataStore(): DataStore {
  if (instance) return instance;
  if (DATA_PROVIDER === 'firebase') {
    instance = new FirestoreStore(getFirebase().db);
  } else if (DATA_PROVIDER === 'local') {
    instance = new LocalStorageStore();
  } else {
    throw new Error(`Unknown VITE_DATA_PROVIDER "${DATA_PROVIDER}". Use "firebase" or "local".`);
  }
  return instance;
}

/** Test hook: replace the store. */
export function setDataStoreForTests(store: DataStore | null): void {
  instance = store;
}

export * from './DataStore';
