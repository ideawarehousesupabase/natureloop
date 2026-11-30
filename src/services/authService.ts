import type { AuthProvider } from '@/auth/AuthProvider';
import { FirestoreAuthProvider } from '@/auth/firestoreAuthProvider';
import { LocalAuthProvider } from '@/auth/localAuthProvider';
import { getFirebase } from '@/firebase/config';
import { getDataStore } from '@/storage';

const AUTH_PROVIDER = import.meta.env.VITE_AUTH_PROVIDER || 'local';

let provider: AuthProvider | null = null;

/** Returns the active login provider: accounts in Firestore ("firestore") or in browser storage ("local"). */
export function getAuthProvider(): AuthProvider {
  if (provider) return provider;
  if (AUTH_PROVIDER === 'firestore') {
    provider = new FirestoreAuthProvider(getFirebase().db);
  } else if (AUTH_PROVIDER === 'local') {
    provider = new LocalAuthProvider(getDataStore());
  } else {
    throw new Error(`Unknown VITE_AUTH_PROVIDER "${AUTH_PROVIDER}". Use "firestore" or "local".`);
  }
  return provider;
}
