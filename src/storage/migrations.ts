/**
 * Schema migrations for locally stored data. Runs once on app start.
 * Each migration upgrades from version N-1 to N and must be idempotent.
 */

export const CURRENT_SCHEMA_VERSION = 1;
const SCHEMA_KEY = 'natureloop:schemaVersion';
const PREFIX = 'natureloop:v1:';

type Migration = (storage: Storage) => void;

const MIGRATIONS: Record<number, Migration> = {
  /**
   * v1: move prototype accounts from the ad-hoc `natureloop_users` key into the
   * `users` collection, and drop the old prototype session key.
   */
  1: (storage) => {
    const legacyRaw = storage.getItem('natureloop_users');
    if (legacyRaw) {
      try {
        const legacy = JSON.parse(legacyRaw) as Array<Record<string, unknown>>;
        const existing = JSON.parse(storage.getItem(`${PREFIX}users`) ?? '{}') as Record<string, unknown>;
        for (const u of Array.isArray(legacy) ? legacy : []) {
          if (typeof u.id !== 'string' || typeof u.email !== 'string') continue;
          if (existing[u.id]) continue;
          existing[u.id] = {
            ...u,
            status: 'active',
            // Prototype allowed self-selected staff roles; keep role but flag for admin review.
            roleReviewRequired:
              u.role === 'NatureLoop Ecologist' || u.role === 'Field Surveyor' ? true : undefined,
          };
        }
        storage.setItem(`${PREFIX}users`, JSON.stringify(existing));
      } catch {
        // Unreadable legacy data is left in place for manual recovery.
        return;
      }
      storage.removeItem('natureloop_users');
    }
    storage.removeItem('natureloop_session');
  },
};

export function runMigrations(storage: Storage): void {
  const current = Number(storage.getItem(SCHEMA_KEY) ?? '0') || 0;
  for (let v = current + 1; v <= CURRENT_SCHEMA_VERSION; v++) {
    MIGRATIONS[v]?.(storage);
    storage.setItem(SCHEMA_KEY, String(v));
  }
}
