export type UserRole =
  | 'NatureLoop Ecologist'
  | 'Field Surveyor'
  | 'Habitat Bank Operator'
  | 'Landowner / Farm Estate'
  | 'Developer'
  | 'Community Land Trust'
  | 'Local Planning Authority Officer';

export const USER_ROLES: UserRole[] = [
  'NatureLoop Ecologist',
  'Field Surveyor',
  'Habitat Bank Operator',
  'Landowner / Farm Estate',
  'Developer',
  'Community Land Trust',
  'Local Planning Authority Officer',
];

/** Staff roles are granted by a NatureLoop Ecologist, never self-selected. */
export const STAFF_ROLES: UserRole[] = ['NatureLoop Ecologist', 'Field Surveyor'];

/** Roles a person may choose for themselves when registering. */
export const SELF_REGISTER_ROLES: UserRole[] = USER_ROLES.filter((r) => !STAFF_ROLES.includes(r));

export type UserStatus = 'active' | 'disabled';

export interface User {
  id: string;
  fullName: string;
  email: string;
  organisation: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  /** Set when a temporary password was issued; the user must change it at next sign-in. */
  mustChangePassword?: boolean;
  /** Set by the v1 migration for prototype accounts that self-selected a staff role. */
  roleReviewRequired?: boolean;
}

/** User without credentials — safe to show in admin screens and pass around the UI. */
export type PublicUser = Omit<User, 'passwordHash' | 'passwordSalt'>;

export interface SessionUser {
  id: string;
  fullName: string;
  email: string;
  organisation: string;
  role: UserRole;
  loggedInAt: string;
  mustChangePassword?: boolean;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  organisation: string;
  role: UserRole;
  password: string;
  confirmPassword: string;
  /** Only honoured for the very first account in a fresh browser. */
  makeAdmin?: boolean;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface AuthResult<T = void> {
  success: boolean;
  message: string;
  data?: T;
}

export const MIN_PASSWORD_LENGTH = 10;
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const MAX_FAILED_SIGN_INS = 5;
export const LOCKOUT_MS = 5 * 60 * 1000;
