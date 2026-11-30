import type { DataStore, StoredDoc } from '@/storage/DataStore';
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
  type User,
  type UserRole,
  type UserStatus,
} from '@/types/auth';
import type { AuthProvider } from './AuthProvider';
import { generateSalt, hashPassword, verifyPassword } from './passwordHash';

/**
 * Local (browser-only) authentication.
 *
 * SECURITY NOTE: this is client-side authentication. Anyone with access to the browser's
 * developer tools can read or modify localStorage. It is suitable for a single-machine MVP
 * and demos only, and is replaced by Firebase Auth later.
 */

interface SessionDoc extends StoredDoc {
  id: 'current';
  userId: string;
  createdAt: string;
  expiresAt: string;
}

interface AttemptDoc extends StoredDoc {
  failures: number;
  lockedUntil?: string;
}

const normaliseEmail = (email: string) => email.trim().toLowerCase();
const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const newId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? `usr_${crypto.randomUUID()}`
    : `usr_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

export function toPublicUser(user: User): PublicUser {
  const copy: Partial<User> = { ...user };
  delete copy.passwordHash;
  delete copy.passwordSalt;
  return copy as PublicUser;
}

function toSessionUser(user: User, loggedInAt: string): SessionUser {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    organisation: user.organisation,
    role: user.role,
    loggedInAt,
    mustChangePassword: user.mustChangePassword,
  };
}

function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  return null;
}

export class LocalAuthProvider implements AuthProvider {
  readonly id = 'local' as const;
  readonly supportsTemporaryPasswords = true;

  async sendResetEmailFor(): Promise<AuthResult> {
    return { success: false, message: 'Reset emails are not available for local accounts. Set a temporary password instead.' };
  }
  constructor(
    private readonly store: DataStore,
    private readonly now: () => number = () => Date.now()
  ) {}

  private async findByEmail(email: string): Promise<User | null> {
    const users = await this.store.list<User>('users');
    return users.find((u) => normaliseEmail(u.email) === normaliseEmail(email)) ?? null;
  }

  private async requireAdmin(actor: SessionUser): Promise<AuthResult | null> {
    const fresh = await this.store.get<User>('users', actor.id);
    if (!fresh || fresh.role !== 'NatureLoop Ecologist' || fresh.status !== 'active') {
      return { success: false, message: 'Only a NatureLoop Ecologist can manage user accounts.' };
    }
    return null;
  }

  async isFirstAccount(): Promise<boolean> {
    return (await this.store.list<User>('users')).length === 0;
  }

  async register(payload: RegisterPayload): Promise<AuthResult<SessionUser>> {
    const fullName = payload.fullName.trim();
    const organisation = payload.organisation.trim();
    const email = normaliseEmail(payload.email);

    if (!fullName || !email || !organisation || !payload.password || !payload.confirmPassword) {
      return { success: false, message: 'Please complete all required registration fields.' };
    }
    if (!isValidEmail(email)) return { success: false, message: 'Please enter a valid email address.' };

    const first = await this.isFirstAccount();
    const makeAdmin = first && payload.makeAdmin === true;
    const role: UserRole = makeAdmin ? 'NatureLoop Ecologist' : payload.role;
    if (!USER_ROLES.includes(role)) return { success: false, message: 'Please select a valid user role.' };
    if (!makeAdmin && !SELF_REGISTER_ROLES.includes(role)) {
      return {
        success: false,
        message:
          'NatureLoop Ecologist and Field Surveyor roles are assigned by a NatureLoop Ecologist. Register with a client role and ask an administrator to change it.',
      };
    }
    const problem = passwordProblem(payload.password);
    if (problem) return { success: false, message: problem };
    if (payload.password !== payload.confirmPassword) {
      return { success: false, message: 'Passwords do not match. Please check and try again.' };
    }
    if (await this.findByEmail(email)) {
      return { success: false, message: 'An account with this email address is already registered.' };
    }

    const passwordSalt = generateSalt();
    const passwordHash = await hashPassword(payload.password, passwordSalt);
    const createdAt = new Date(this.now()).toISOString();
    const user: User = {
      id: newId(),
      fullName,
      email,
      organisation,
      role,
      status: 'active',
      passwordHash,
      passwordSalt,
      createdAt,
    };
    await this.store.set<User>('users', user);
    return {
      success: true,
      message: makeAdmin
        ? 'Administrator (NatureLoop Ecologist) account created. Please sign in.'
        : 'Account created. Please sign in.',
      data: toSessionUser(user, createdAt),
    };
  }

  async signIn(payload: LoginPayload): Promise<AuthResult<SessionUser>> {
    const email = normaliseEmail(payload.email);
    if (!email || !payload.password) {
      return { success: false, message: 'Please enter both your email address and password.' };
    }

    const attempt = await this.store.get<AttemptDoc>('authAttempts', email);
    if (attempt?.lockedUntil && Date.parse(attempt.lockedUntil) > this.now()) {
      const mins = Math.ceil((Date.parse(attempt.lockedUntil) - this.now()) / 60000);
      return {
        success: false,
        message: `Too many failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
      };
    }

    const user = await this.findByEmail(email);
    const ok = user ? await verifyPassword(payload.password, user.passwordSalt, user.passwordHash) : false;

    if (!user || !ok) {
      const failures = (attempt?.lockedUntil ? 0 : attempt?.failures ?? 0) + 1;
      const locked = failures >= MAX_FAILED_SIGN_INS;
      await this.store.set<AttemptDoc>('authAttempts', {
        id: email,
        failures: locked ? 0 : failures,
        lockedUntil: locked ? new Date(this.now() + LOCKOUT_MS).toISOString() : undefined,
      });
      return {
        success: false,
        message: locked
          ? 'Too many failed sign-in attempts. This account is locked for 5 minutes.'
          : 'Invalid email address or password.',
      };
    }
    if (user.status !== 'active') {
      return { success: false, message: 'This account has been disabled. Contact a NatureLoop Ecologist.' };
    }

    const nowIso = new Date(this.now()).toISOString();
    await this.store.runTransaction((tx) => {
      tx.remove('authAttempts', email);
      tx.set<SessionDoc>('sessions', {
        id: 'current',
        userId: user.id,
        createdAt: nowIso,
        expiresAt: new Date(this.now() + SESSION_TTL_MS).toISOString(),
      });
    });
    return { success: true, message: 'Signed in.', data: toSessionUser(user, nowIso) };
  }

  async signOut(): Promise<void> {
    await this.store.remove('sessions', 'current');
  }

  async getCurrentUser(): Promise<SessionUser | null> {
    const session = await this.store.get<SessionDoc>('sessions', 'current');
    if (!session) return null;
    if (Date.parse(session.expiresAt) <= this.now()) {
      await this.signOut();
      return null;
    }
    const user = await this.store.get<User>('users', session.userId);
    if (!user || user.status !== 'active') {
      await this.signOut();
      return null;
    }
    return toSessionUser(user, session.createdAt);
  }

  async touchSession(): Promise<void> {
    const session = await this.store.get<SessionDoc>('sessions', 'current');
    if (!session || Date.parse(session.expiresAt) <= this.now()) return;
    const expiresAt = new Date(this.now() + SESSION_TTL_MS).toISOString();
    // Avoid rewriting storage more than once a minute.
    if (Date.parse(expiresAt) - Date.parse(session.expiresAt) < 60_000) return;
    await this.store.update<SessionDoc>('sessions', 'current', { expiresAt });
  }

  onAuthChange(cb: (user: SessionUser | null) => void): () => void {
    let last: string | null | undefined;
    const check = async () => {
      const user = await this.getCurrentUser();
      const key = user ? `${user.id}|${user.role}|${user.mustChangePassword ?? ''}` : null;
      if (key !== last) {
        last = key;
        cb(user);
      }
    };
    const unsubSessions = this.store.subscribe('sessions', () => void check());
    const unsubUsers = this.store.subscribe('users', () => void check());
    return () => {
      unsubSessions();
      unsubUsers();
    };
  }

  async listUsers(actor: SessionUser): Promise<PublicUser[]> {
    if (await this.requireAdmin(actor)) return [];
    const users = await this.store.list<User>('users');
    return users.map(toPublicUser).sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  async updateRole(actor: SessionUser, userId: string, role: UserRole): Promise<AuthResult> {
    const denied = await this.requireAdmin(actor);
    if (denied) return denied;
    if (!USER_ROLES.includes(role)) return { success: false, message: 'Unknown role.' };
    if (userId === actor.id && role !== 'NatureLoop Ecologist') {
      const admins = (await this.store.list<User>('users')).filter(
        (u) => u.role === 'NatureLoop Ecologist' && u.status === 'active'
      );
      if (admins.length <= 1) {
        return { success: false, message: 'You are the only NatureLoop Ecologist; assign another first.' };
      }
    }
    await this.store.update<User>('users', userId, { role, roleReviewRequired: undefined });
    return { success: true, message: `Role updated to ${role}.` };
  }

  async setStatus(actor: SessionUser, userId: string, status: UserStatus): Promise<AuthResult> {
    const denied = await this.requireAdmin(actor);
    if (denied) return denied;
    if (userId === actor.id) return { success: false, message: 'You cannot disable your own account.' };
    await this.store.update<User>('users', userId, { status });
    return { success: true, message: status === 'active' ? 'Account enabled.' : 'Account disabled.' };
  }

  async setTemporaryPassword(actor: SessionUser, userId: string, password: string): Promise<AuthResult> {
    const denied = await this.requireAdmin(actor);
    if (denied) return denied;
    const problem = passwordProblem(password);
    if (problem) return { success: false, message: problem };
    const passwordSalt = generateSalt();
    const passwordHash = await hashPassword(password, passwordSalt);
    await this.store.update<User>('users', userId, {
      passwordHash,
      passwordSalt,
      mustChangePassword: userId !== actor.id,
    });
    return { success: true, message: 'Temporary password set. The user must change it at next sign-in.' };
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<AuthResult> {
    const session = await this.getCurrentUser();
    if (!session) return { success: false, message: 'Please sign in again.' };
    const user = await this.store.get<User>('users', session.id);
    if (!user) return { success: false, message: 'Account not found.' };
    if (!(await verifyPassword(currentPassword, user.passwordSalt, user.passwordHash))) {
      return { success: false, message: 'Current password is incorrect.' };
    }
    const problem = passwordProblem(newPassword);
    if (problem) return { success: false, message: problem };
    const passwordSalt = generateSalt();
    const passwordHash = await hashPassword(newPassword, passwordSalt);
    await this.store.update<User>('users', user.id, { passwordHash, passwordSalt, mustChangePassword: false });
    return { success: true, message: 'Password changed.' };
  }

  async resetPassword(): Promise<AuthResult> {
    return {
      success: false,
      message:
        'Please contact your NatureLoop administrator to reset your password.',
    };
  }
}
