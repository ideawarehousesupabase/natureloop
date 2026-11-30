import type {
  AuthResult,
  LoginPayload,
  PublicUser,
  RegisterPayload,
  SessionUser,
  UserRole,
  UserStatus,
} from '@/types/auth';

/**
 * Authentication contract, implemented by `FirestoreAuthProvider` (accounts stored in Firestore)
 * and `LocalAuthProvider` (browser storage, for offline demos).
 */
export interface AuthProvider {
  readonly id: 'local' | 'firestore';
  /** Whether an admin can give a user a temporary password. */
  readonly supportsTemporaryPasswords: boolean;
  register(payload: RegisterPayload): Promise<AuthResult<SessionUser>>;
  signIn(payload: LoginPayload): Promise<AuthResult<SessionUser>>;
  signOut(): Promise<void>;
  /** Returns the signed-in user, or null if there is no valid (unexpired) session. */
  getCurrentUser(): Promise<SessionUser | null>;
  /** Extends the session on user activity. */
  touchSession(): Promise<void>;
  onAuthChange(cb: (user: SessionUser | null) => void): () => void;
  isFirstAccount(): Promise<boolean>;
  listUsers(actor: SessionUser): Promise<PublicUser[]>;
  updateRole(actor: SessionUser, userId: string, role: UserRole): Promise<AuthResult>;
  setStatus(actor: SessionUser, userId: string, status: UserStatus): Promise<AuthResult>;
  setTemporaryPassword(actor: SessionUser, userId: string, password: string): Promise<AuthResult>;
  /** Sends the user a password-reset email, where an email service is available. */
  sendResetEmailFor(actor: SessionUser, userId: string): Promise<AuthResult>;
  changePassword(currentPassword: string, newPassword: string): Promise<AuthResult>;
  /** Email-based self-service reset. */
  resetPassword(email: string): Promise<AuthResult>;
}
