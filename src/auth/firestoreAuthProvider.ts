import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import {
  LOCKOUT_MS,
  MAX_FAILED_SIGN_INS,
  MIN_PASSWORD_LENGTH,
  SELF_REGISTER_ROLES,
  SESSION_TTL_MS,
  USER_ROLES,
  type AuthResult,
  type LoginPayload,
  type PublicUser,
  type RegisterPayload,
  type SessionUser,
  type UserRole,
  type UserStatus,
} from '@/types/auth';
import type { AuthProvider } from './AuthProvider';
import { generateSalt, hashPassword, verifyPassword } from './passwordHash';

/**
 * Login built on plain Firestore CRUD (no Firebase Authentication).
 *
 *  users/{uid}             profile: name, email, organisation, role, status
 *  credentials/{emailKey}  salted PBKDF2 password hash + failed-attempt counter; emailKey = SHA-256 of the email
 *  appMeta/bootstrap       records the first (admin) account, so only one admin can be self-created
 *
 * The signed-in session is kept on this device (localStorage) for 8 hours, extended by activity.
 * Because Firestore cannot tell callers apart without Firebase Authentication, roles and site access
 * are enforced by the app (accessControl.ts); firestore.rules protect structure only.
 */

interface Profile {
  fullName: string;
  email: string;
  organisation: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  mustChangePassword?: boolean;
}

interface Credential {
  uid: string;
  passwordHash: string;
  passwordSalt: string;
  failures: number;
  lockedUntil: string | null;
}

interface Session {
  uid: string;
  createdAt: string;
  expiresAt: string;
}

const SESSION_KEY = 'natureloop:session';
const normaliseEmail = (email: string) => email.trim().toLowerCase();
const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export async function emailKey(email: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normaliseEmail(email)));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function newUid(): string {
  return `usr_${crypto.randomUUID().replace(/-/g, '')}`;
}

function passwordProblem(password: string): string | null {
  return password.length < MIN_PASSWORD_LENGTH ? `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` : null;
}

function toSession(uid: string, p: Profile, loggedInAt: string): SessionUser {
  return {
    id: uid,
    fullName: p.fullName,
    email: p.email,
    organisation: p.organisation,
    role: p.role,
    loggedInAt,
    mustChangePassword: p.mustChangePassword,
  };
}

function offline(err: unknown): string {
  const code = (err as { code?: string }).code;
  if (code === 'unavailable') return 'You appear to be offline. Please check your connection and try again.';
  if (code === 'permission-denied') return 'The database refused this action. Please contact your NatureLoop administrator.';
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

export class FirestoreAuthProvider implements AuthProvider {
  readonly id = 'firestore' as const;
  readonly supportsTemporaryPasswords = true;
  private readonly listeners = new Set<(u: SessionUser | null) => void>();

  constructor(
    private readonly db: Firestore,
    private readonly storage: Storage = window.localStorage,
    private readonly now: () => number = () => Date.now()
  ) {
    if (typeof window !== 'undefined' && storage === window.localStorage) {
      // Sign-in / sign-out in another tab.
      window.addEventListener('storage', (e) => {
        if (e.key === SESSION_KEY) void this.getCurrentUser().then((u) => this.notify(u));
      });
    }
  }

  // ---- session (this device) -------------------------------------------------------------------

  private readSession(): Session | null {
    try {
      const raw = this.storage.getItem(SESSION_KEY);
      const s = raw ? (JSON.parse(raw) as Session) : null;
      return s && typeof s.uid === 'string' && typeof s.expiresAt === 'string' ? s : null;
    } catch {
      return null;
    }
  }

  private writeSession(s: Session | null) {
    if (s) this.storage.setItem(SESSION_KEY, JSON.stringify(s));
    else this.storage.removeItem(SESSION_KEY);
  }

  private notify(u: SessionUser | null) {
    this.listeners.forEach((cb) => cb(u));
  }

  private async profile(uid: string): Promise<Profile | null> {
    const snap = await getDoc(doc(this.db, 'users', uid));
    return snap.exists() ? (snap.data() as Profile) : null;
  }

  private async requireAdmin(actor: SessionUser): Promise<AuthResult | null> {
    const p = await this.profile(actor.id).catch(() => null);
    if (!p || p.role !== 'NatureLoop Ecologist' || p.status !== 'active') {
      return { success: false, message: 'Only a NatureLoop Ecologist can manage user accounts.' };
    }
    return null;
  }

  // ---- AuthProvider ----------------------------------------------------------------------------

  async isFirstAccount(): Promise<boolean> {
    try {
      return !(await getDoc(doc(this.db, 'appMeta', 'bootstrap'))).exists();
    } catch {
      return false;
    }
  }

  async register(payload: RegisterPayload): Promise<AuthResult<SessionUser>> {
    const fullName = payload.fullName.trim();
    const organisation = payload.organisation.trim();
    const email = normaliseEmail(payload.email);
    if (!fullName || !email || !organisation || !payload.password || !payload.confirmPassword) {
      return { success: false, message: 'Please complete all required registration fields.' };
    }
    if (!isValidEmail(email)) return { success: false, message: 'Please enter a valid email address.' };
    if (!USER_ROLES.includes(payload.role)) return { success: false, message: 'Please select a valid user role.' };
    const problem = passwordProblem(payload.password);
    if (problem) return { success: false, message: problem };
    if (payload.password !== payload.confirmPassword) {
      return { success: false, message: 'Passwords do not match. Please check and try again.' };
    }

    const key = await emailKey(email);
    const passwordSalt = generateSalt();
    const passwordHash = await hashPassword(payload.password, passwordSalt);
    const uid = newUid();
    const createdAt = new Date(this.now()).toISOString();
    const credRef = doc(this.db, 'credentials', key);
    const bootRef = doc(this.db, 'appMeta', 'bootstrap');

    try {
      const profile = await runTransaction(this.db, async (t) => {
        if ((await t.get(credRef)).exists()) throw new Error('An account with this email address is already registered.');
        const first = !(await t.get(bootRef)).exists();
        const makeAdmin = first && payload.makeAdmin === true;
        const role: UserRole = makeAdmin ? 'NatureLoop Ecologist' : payload.role;
        if (!makeAdmin && !SELF_REGISTER_ROLES.includes(role)) {
          throw new Error(
            'NatureLoop Ecologist and Field Surveyor roles are assigned by a NatureLoop Ecologist. Register with a client role first.'
          );
        }
        const p: Profile = { fullName, email, organisation, role, status: 'active', createdAt };
        t.set(doc(this.db, 'users', uid), p);
        t.set(credRef, { uid, passwordHash, passwordSalt, failures: 0, lockedUntil: null } satisfies Credential);
        if (makeAdmin) t.set(bootRef, { adminUid: uid, createdAt });
        return p;
      });
      return {
        success: true,
        message:
          profile.role === 'NatureLoop Ecologist'
            ? 'Administrator (NatureLoop Ecologist) account created. Please sign in.'
            : 'Account created. Please sign in.',
        data: toSession(uid, profile, createdAt),
      };
    } catch (err) {
      return { success: false, message: offline(err) };
    }
  }

  async signIn(payload: LoginPayload): Promise<AuthResult<SessionUser>> {
    const email = normaliseEmail(payload.email);
    if (!email || !payload.password) return { success: false, message: 'Please enter both your email address and password.' };
    try {
      const credRef = doc(this.db, 'credentials', await emailKey(email));
      const snap = await getDoc(credRef);
      if (!snap.exists()) return { success: false, message: 'Invalid email address or password.' };
      const cred = snap.data() as Credential;
      if (cred.lockedUntil && Date.parse(cred.lockedUntil) > this.now()) {
        const mins = Math.ceil((Date.parse(cred.lockedUntil) - this.now()) / 60000);
        return { success: false, message: `Too many failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` };
      }
      if (!(await verifyPassword(payload.password, cred.passwordSalt, cred.passwordHash))) {
        const failures = (cred.lockedUntil ? 0 : cred.failures ?? 0) + 1;
        const locked = failures >= MAX_FAILED_SIGN_INS;
        await updateDoc(credRef, {
          failures: locked ? 0 : failures,
          lockedUntil: locked ? new Date(this.now() + LOCKOUT_MS).toISOString() : null,
        });
        return {
          success: false,
          message: locked ? 'Too many failed sign-in attempts. This account is locked for 5 minutes.' : 'Invalid email address or password.',
        };
      }
      const p = await this.profile(cred.uid);
      if (!p) return { success: false, message: 'This account has no NatureLoop profile. Contact your administrator.' };
      if (p.status !== 'active') return { success: false, message: 'This account has been disabled. Contact a NatureLoop Ecologist.' };
      if (cred.failures || cred.lockedUntil) await updateDoc(credRef, { failures: 0, lockedUntil: null });
      const nowIso = new Date(this.now()).toISOString();
      this.writeSession({ uid: cred.uid, createdAt: nowIso, expiresAt: new Date(this.now() + SESSION_TTL_MS).toISOString() });
      const user = toSession(cred.uid, p, nowIso);
      this.notify(user);
      return { success: true, message: 'Signed in.', data: user };
    } catch (err) {
      return { success: false, message: offline(err) };
    }
  }

  async signOut(): Promise<void> {
    this.writeSession(null);
    this.notify(null);
  }

  async getCurrentUser(): Promise<SessionUser | null> {
    const s = this.readSession();
    if (!s) return null;
    if (Date.parse(s.expiresAt) <= this.now()) {
      this.writeSession(null);
      return null;
    }
    const p = await this.profile(s.uid).catch(() => null);
    if (!p || p.status !== 'active') {
      if (p) this.writeSession(null);
      return null;
    }
    return toSession(s.uid, p, s.createdAt);
  }

  async touchSession(): Promise<void> {
    const s = this.readSession();
    if (!s || Date.parse(s.expiresAt) <= this.now()) return;
    const expiresAt = new Date(this.now() + SESSION_TTL_MS).toISOString();
    if (Date.parse(expiresAt) - Date.parse(s.expiresAt) < 60_000) return;
    this.writeSession({ ...s, expiresAt });
  }

  onAuthChange(cb: (user: SessionUser | null) => void): () => void {
    let profileUnsub: (() => void) | null = null;
    let watching: string | null = null;
    let last: string | null | undefined;
    const emit = (u: SessionUser | null) => {
      const key = u ? `${u.id}|${u.role}|${u.fullName}|${u.mustChangePassword ?? ''}` : null;
      if (key !== last) {
        last = key;
        cb(u);
      }
    };
    // Follow the signed-in user's profile so role changes and disabling take effect immediately.
    const follow = (u: SessionUser | null) => {
      if ((u?.id ?? null) !== watching) {
        profileUnsub?.();
        profileUnsub = null;
        watching = u?.id ?? null;
        if (u) {
          const s = this.readSession();
          profileUnsub = onSnapshot(
            doc(this.db, 'users', u.id),
            (snap) => {
              const p = snap.exists() ? (snap.data() as Profile) : null;
              if (!p || p.status !== 'active') {
                this.writeSession(null);
                emit(null);
              } else emit(toSession(u.id, p, s?.createdAt ?? u.loggedInAt));
            },
            () => undefined
          );
        }
      }
      emit(u);
    };
    this.listeners.add(follow);
    void this.getCurrentUser().then(follow);
    return () => {
      this.listeners.delete(follow);
      profileUnsub?.();
    };
  }

  async listUsers(actor: SessionUser): Promise<PublicUser[]> {
    if (await this.requireAdmin(actor)) return [];
    const snap = await getDocs(collection(this.db, 'users'));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Profile) })).sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  async updateRole(actor: SessionUser, userId: string, role: UserRole): Promise<AuthResult> {
    const denied = await this.requireAdmin(actor);
    if (denied) return denied;
    if (!USER_ROLES.includes(role)) return { success: false, message: 'Unknown role.' };
    try {
      if (userId === actor.id && role !== 'NatureLoop Ecologist') {
        const admins = await getDocs(query(collection(this.db, 'users'), where('role', '==', 'NatureLoop Ecologist')));
        if (admins.docs.filter((d) => d.data().status === 'active').length <= 1) {
          return { success: false, message: 'You are the only NatureLoop Ecologist; assign another first.' };
        }
      }
      await updateDoc(doc(this.db, 'users', userId), { role });
      return { success: true, message: `Role updated to ${role}.` };
    } catch (err) {
      return { success: false, message: offline(err) };
    }
  }

  async setStatus(actor: SessionUser, userId: string, status: UserStatus): Promise<AuthResult> {
    const denied = await this.requireAdmin(actor);
    if (denied) return denied;
    if (userId === actor.id) return { success: false, message: 'You cannot disable your own account.' };
    try {
      await updateDoc(doc(this.db, 'users', userId), { status });
      return { success: true, message: status === 'active' ? 'Account enabled.' : 'Account disabled.' };
    } catch (err) {
      return { success: false, message: offline(err) };
    }
  }

  private async setPassword(uid: string, password: string, mustChange: boolean): Promise<void> {
    const p = await this.profile(uid);
    if (!p) throw new Error('User not found.');
    const passwordSalt = generateSalt();
    const passwordHash = await hashPassword(password, passwordSalt);
    await updateDoc(doc(this.db, 'credentials', await emailKey(p.email)), { passwordHash, passwordSalt, failures: 0, lockedUntil: null });
    await updateDoc(doc(this.db, 'users', uid), { mustChangePassword: mustChange });
  }

  async setTemporaryPassword(actor: SessionUser, userId: string, password: string): Promise<AuthResult> {
    const denied = await this.requireAdmin(actor);
    if (denied) return denied;
    const problem = passwordProblem(password);
    if (problem) return { success: false, message: problem };
    try {
      await this.setPassword(userId, password, userId !== actor.id);
      return { success: true, message: 'Temporary password set. The user must change it at next sign-in.' };
    } catch (err) {
      return { success: false, message: offline(err) };
    }
  }

  async sendResetEmailFor(): Promise<AuthResult> {
    return { success: false, message: 'Set a temporary password for the user instead.' };
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<AuthResult> {
    const user = await this.getCurrentUser();
    if (!user) return { success: false, message: 'Please sign in again.' };
    const problem = passwordProblem(newPassword);
    if (problem) return { success: false, message: problem };
    try {
      const cred = (await getDoc(doc(this.db, 'credentials', await emailKey(user.email)))).data() as Credential | undefined;
      if (!cred || !(await verifyPassword(currentPassword, cred.passwordSalt, cred.passwordHash))) {
        return { success: false, message: 'Current password is incorrect.' };
      }
      await this.setPassword(user.id, newPassword, false);
      return { success: true, message: 'Password changed.' };
    } catch (err) {
      return { success: false, message: offline(err) };
    }
  }

  async resetPassword(): Promise<AuthResult> {
    return {
      success: false,
      message: 'Please contact your NatureLoop administrator, who can set a temporary password for you.',
    };
  }
}
