import type { SessionUser, UserRole } from '@/types/auth';
import { getRoleCapabilities, type RoleCapabilities } from '@/utils/rolePermissions';

/**
 * Access control for the local MVP.
 *
 * SECURITY NOTE: these checks run in the browser. They stop the UI and the repository layer
 * from performing actions a role is not allowed to perform, but anyone with developer tools
 * can edit localStorage directly. This rule set becomes `firestore.rules` when the app moves
 * to Firebase; until then it is suitable for single-machine use and demos only.
 */

export class AccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessDeniedError';
  }
}

export type Action =
  | 'site.create'
  | 'site.edit'
  | 'site.manageMembers'
  | 'baseline.record'
  | 'feasibility.run'
  | 'feasibility.review'
  | 'regulatory.review'
  | 'phase.transition'
  | 'monitoring.record'
  | 'schedule.manage'
  | 'instrument.manage'
  | 'dataLoop.review'
  | 'report.generate'
  | 'csv.import'
  | 'species.viewSensitive'
  | 'users.manage'
  | 'data.clearAll';

export interface SiteMembership {
  memberUids?: string[];
}

const STAFF: UserRole[] = ['NatureLoop Ecologist', 'Field Surveyor'];

export function isStaff(role: UserRole): boolean {
  return STAFF.includes(role);
}

export function isEcologist(user: Pick<SessionUser, 'role'> | null | undefined): boolean {
  return user?.role === 'NatureLoop Ecologist';
}

/** Ecologists see every site; everyone else sees only sites they are a member of. */
export function canViewSite(user: SessionUser | null, site: SiteMembership | undefined): boolean {
  if (!user || !site) return false;
  if (user.role === 'NatureLoop Ecologist') return true;
  return (site.memberUids ?? []).includes(user.id);
}

function capabilityFor(caps: RoleCapabilities, action: Action, role: UserRole): boolean {
  switch (action) {
    case 'site.create':
    case 'site.edit':
      return caps.canCreateOrEditSite;
    case 'site.manageMembers':
    case 'users.manage':
    case 'data.clearAll':
    case 'instrument.manage':
      return role === 'NatureLoop Ecologist';
    case 'baseline.record':
      return caps.canRecordBaselineSurvey;
    case 'feasibility.run':
      return role === 'NatureLoop Ecologist';
    case 'feasibility.review':
      return caps.canReviewFeasibility;
    case 'regulatory.review':
      return caps.canReviewRegulatory;
    case 'phase.transition':
      return caps.canInitiatePhaseB;
    case 'monitoring.record':
      return caps.canRecordMonitoringSurvey;
    case 'schedule.manage':
      return caps.canManageSchedule;
    case 'dataLoop.review':
      return caps.canApplyDataLoopRefinement;
    case 'report.generate':
      return caps.canGenerateReport;
    case 'csv.import':
      return caps.canRecordBaselineSurvey || caps.canCreateOrEditSite;
    case 'species.viewSensitive':
      return isStaff(role);
    default:
      return false;
  }
}

/** True when `user` may perform `action` (on `site`, when the action is site-scoped). */
export function can(user: SessionUser | null, action: Action, site?: SiteMembership): boolean {
  if (!user) return false;
  const caps = getRoleCapabilities(user.role);
  if (caps.isReadOnly) return false;
  if (!capabilityFor(caps, action, user.role)) return false;
  if (site && action !== 'site.create' && !canViewSite(user, site)) return false;
  return true;
}

/** Throws AccessDeniedError unless `user` may perform `action`. Use in every repository write. */
export function assertCan(user: SessionUser | null, action: Action, site?: SiteMembership): void {
  if (!user) throw new AccessDeniedError('Please sign in to continue.');
  if (!can(user, action, site)) {
    throw new AccessDeniedError(
      `Your role (${user.role}) does not allow this action${site ? ' on this site' : ''}.`
    );
  }
}
