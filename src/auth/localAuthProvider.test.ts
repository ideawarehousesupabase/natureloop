import { describe, expect, it } from 'vitest';
import { LocalStorageStore } from '@/storage/localStorageStore';
import { MemoryStorage } from '@/storage/testUtils';
import type { RegisterPayload, User } from '@/types/auth';
import { LocalAuthProvider } from './localAuthProvider';

const PASSWORD = 'correct-horse-1';

function setup() {
  let clock = Date.parse('2026-11-28T09:00:00Z');
  const store = new LocalStorageStore({ storage: new MemoryStorage(), crossTab: false });
  const auth = new LocalAuthProvider(store, () => clock);
  return { store, auth, advance: (ms: number) => (clock += ms) };
}

const payload = (over: Partial<RegisterPayload> = {}): RegisterPayload => ({
  fullName: 'Test User',
  email: 'test@example.com',
  organisation: 'Org',
  role: 'Developer',
  password: PASSWORD,
  confirmPassword: PASSWORD,
  ...over,
});

describe('LocalAuthProvider', () => {
  it('lets only the very first account become the admin ecologist', async () => {
    const { auth } = setup();
    expect(await auth.isFirstAccount()).toBe(true);
    const first = await auth.register(payload({ email: 'admin@x.com', makeAdmin: true }));
    expect(first.data?.role).toBe('NatureLoop Ecologist');
    const second = await auth.register(payload({ email: 'b@x.com', makeAdmin: true }));
    expect(second.data?.role).toBe('Developer');
  });

  it('refuses self-registration with staff roles', async () => {
    const { auth } = setup();
    await auth.register(payload({ email: 'admin@x.com', makeAdmin: true }));
    const res = await auth.register(payload({ role: 'Field Surveyor' }));
    expect(res.success).toBe(false);
    expect(res.message).toMatch(/assigned by a NatureLoop Ecologist/);
  });

  it('enforces the minimum password length', async () => {
    const { auth } = setup();
    const res = await auth.register(payload({ password: 'short', confirmPassword: 'short' }));
    expect(res.success).toBe(false);
  });

  it('never stores the plain-text password', async () => {
    const { auth, store } = setup();
    await auth.register(payload());
    const [user] = await store.list<User>('users');
    expect(JSON.stringify(user)).not.toContain(PASSWORD);
  });

  it('signs in, keeps the session, and expires it after 8 hours without activity', async () => {
    const { auth, advance } = setup();
    await auth.register(payload());
    expect((await auth.signIn({ email: 'TEST@example.com', password: PASSWORD })).success).toBe(true);
    expect(await auth.getCurrentUser()).not.toBeNull();
    advance(8 * 60 * 60 * 1000 + 1);
    expect(await auth.getCurrentUser()).toBeNull();
  });

  it('activity extends the session', async () => {
    const { auth, advance } = setup();
    await auth.register(payload());
    await auth.signIn({ email: 'test@example.com', password: PASSWORD });
    advance(7 * 60 * 60 * 1000);
    await auth.touchSession();
    advance(2 * 60 * 60 * 1000);
    expect(await auth.getCurrentUser()).not.toBeNull();
  });

  it('locks the account for 5 minutes after 5 failed attempts', async () => {
    const { auth, advance } = setup();
    await auth.register(payload());
    for (let i = 0; i < 5; i++) await auth.signIn({ email: 'test@example.com', password: 'wrong-password' });
    const locked = await auth.signIn({ email: 'test@example.com', password: PASSWORD });
    expect(locked.success).toBe(false);
    expect(locked.message).toMatch(/Too many failed/);
    advance(5 * 60 * 1000 + 1);
    expect((await auth.signIn({ email: 'test@example.com', password: PASSWORD })).success).toBe(true);
  });

  it('only an ecologist can change roles, and cannot demote the last ecologist', async () => {
    const { auth } = setup();
    const admin = (await auth.register(payload({ email: 'admin@x.com', makeAdmin: true }))).data!;
    const dev = (await auth.register(payload({ email: 'dev@x.com' }))).data!;
    expect((await auth.updateRole(dev, admin.id, 'Developer')).success).toBe(false);
    expect((await auth.updateRole(admin, dev.id, 'Field Surveyor')).success).toBe(true);
    expect((await auth.updateRole(admin, admin.id, 'Developer')).success).toBe(false);
  });

  it('temporary passwords force a change at next sign-in', async () => {
    const { auth } = setup();
    const admin = (await auth.register(payload({ email: 'admin@x.com', makeAdmin: true }))).data!;
    const dev = (await auth.register(payload({ email: 'dev@x.com' }))).data!;
    await auth.setTemporaryPassword(admin, dev.id, 'temporary-pass-9');
    const signed = await auth.signIn({ email: 'dev@x.com', password: 'temporary-pass-9' });
    expect(signed.data?.mustChangePassword).toBe(true);
    expect((await auth.changePassword('temporary-pass-9', 'my-new-password')).success).toBe(true);
    expect((await auth.getCurrentUser())?.mustChangePassword).toBe(false);
  });

  it('disabled accounts cannot sign in', async () => {
    const { auth } = setup();
    const admin = (await auth.register(payload({ email: 'admin@x.com', makeAdmin: true }))).data!;
    const dev = (await auth.register(payload({ email: 'dev@x.com' }))).data!;
    await auth.setStatus(admin, dev.id, 'disabled');
    expect((await auth.signIn({ email: 'dev@x.com', password: PASSWORD })).success).toBe(false);
  });
});
