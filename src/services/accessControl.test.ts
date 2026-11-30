import { describe, expect, it } from 'vitest';
import { USER_ROLES, type SessionUser, type UserRole } from '@/types/auth';
import { AccessDeniedError, assertCan, can, canViewSite, type Action } from './accessControl';

const user = (role: UserRole, id = 'u1'): SessionUser => ({
  id,
  role,
  fullName: role,
  email: `${id}@x.com`,
  organisation: 'Org',
  loggedInAt: '2026-01-01T00:00:00Z',
});

const memberSite = { memberUids: ['u1'] };
const otherSite = { memberUids: ['someone-else'] };

/** Expected allow-list per role (site-scoped actions checked on a site the user belongs to). */
const EXPECTED: Record<UserRole, Action[]> = {
  'NatureLoop Ecologist': [
    'site.create', 'site.edit', 'site.manageMembers', 'baseline.record', 'feasibility.run',
    'feasibility.review', 'regulatory.review', 'phase.transition', 'monitoring.record',
    'schedule.manage', 'instrument.manage', 'dataLoop.review', 'report.generate', 'csv.import',
    'species.viewSensitive', 'users.manage', 'data.clearAll',
  ],
  'Field Surveyor': ['baseline.record', 'monitoring.record', 'schedule.manage', 'csv.import', 'species.viewSensitive'],
  'Habitat Bank Operator': ['feasibility.review', 'phase.transition', 'report.generate'],
  'Landowner / Farm Estate': ['feasibility.review', 'phase.transition', 'report.generate'],
  Developer: ['feasibility.review', 'phase.transition', 'report.generate'],
  'Community Land Trust': ['feasibility.review', 'phase.transition', 'report.generate'],
  'Local Planning Authority Officer': [],
};

const ALL_ACTIONS = EXPECTED['NatureLoop Ecologist'];

describe('accessControl', () => {
  for (const role of USER_ROLES) {
    it(`${role}: allows exactly the expected actions on a member site`, () => {
      const allowed = ALL_ACTIONS.filter((a) => can(user(role), a, memberSite));
      expect(allowed.sort()).toEqual([...EXPECTED[role]].sort());
    });
  }

  it('non-ecologists cannot act on sites they are not members of', () => {
    expect(can(user('Field Surveyor'), 'monitoring.record', otherSite)).toBe(false);
    expect(can(user('Developer'), 'report.generate', otherSite)).toBe(false);
    expect(canViewSite(user('Developer'), otherSite)).toBe(false);
  });

  it('ecologists can view every site', () => {
    expect(canViewSite(user('NatureLoop Ecologist'), otherSite)).toBe(true);
  });

  it('LPA officers are read-only: writes throw AccessDeniedError', () => {
    const lpa = user('Local Planning Authority Officer');
    expect(canViewSite(lpa, memberSite)).toBe(true);
    expect(() => assertCan(lpa, 'monitoring.record', memberSite)).toThrow(AccessDeniedError);
  });

  it('signed-out users can do nothing', () => {
    expect(can(null, 'report.generate')).toBe(false);
    expect(() => assertCan(null, 'site.create')).toThrow(/sign in/);
  });
});
