import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, initializeFirestore, type Firestore } from 'firebase/firestore';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID,
};

const useEmulator = env.VITE_USE_FIREBASE_EMULATOR === 'true';

let services: { app: FirebaseApp; db: Firestore } | null = null;

/** Initialises Firebase once and returns the app and Firestore instances (login uses Firestore, not Firebase Auth). */
export function getFirebase(): { app: FirebaseApp; db: Firestore } {
  if (services) return services;
  if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
    throw new Error('Firebase is not configured. Set the VITE_FIREBASE_* values in .env.');
  }
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  let db: Firestore;
  try {
    db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  } catch {
    db = getFirestore(app); // already initialised (e.g. hot reload)
  }
  if (useEmulator) {
    connectFirestoreEmulator(db, '127.0.0.1', 18080);
  }
  if (env.VITE_FIREBASE_ENABLE_ANALYTICS === 'true' && !useEmulator) {
    void import('firebase/analytics').then(async ({ getAnalytics, isSupported }) => {
      if (await isSupported()) getAnalytics(app);
    });
  }
  services = { app, db };
  return services;
}
