import type { UserRole } from '@/types/auth';

export interface RoleCapabilities {
  isReadOnly: boolean;
  canCreateOrEditSite: boolean;
  canRecordBaselineSurvey: boolean;
  canReviewFeasibility: boolean;
  canInitiatePhaseB: boolean;
  canReviewRegulatory: boolean;
  canRecordMonitoringSurvey: boolean;
  canManageSchedule: boolean;
  canApplyDataLoopRefinement: boolean;
  canGenerateReport: boolean;
  roleSummary: string;
}

export function getRoleCapabilities(role: UserRole): RoleCapabilities {
  switch (role) {
    case 'NatureLoop Ecologist':
      return {
        isReadOnly: false,
        canCreateOrEditSite: true,
        canRecordBaselineSurvey: true,
        canReviewFeasibility: true,
        canInitiatePhaseB: true,
        canReviewRegulatory: true,
        canRecordMonitoringSurvey: true,
        canManageSchedule: true,
        canApplyDataLoopRefinement: true,
        canGenerateReport: true,
        roleSummary: 'Full consultancy workflow access across Phase A, Phase B, and compliance exports.',
      };
    case 'Field Surveyor':
      return {
        isReadOnly: false,
        canCreateOrEditSite: false,
        canRecordBaselineSurvey: true,
        canReviewFeasibility: false,
        canInitiatePhaseB: false,
        canReviewRegulatory: false,
        canRecordMonitoringSurvey: true,
        canManageSchedule: true,
        canApplyDataLoopRefinement: false,
        canGenerateReport: false,
        roleSummary: 'Field survey capture, condition updates, and assigned survey schedule tracking.',
      };
    case 'Local Planning Authority Officer':
      return {
        isReadOnly: true,
        canCreateOrEditSite: false,
        canRecordBaselineSurvey: false,
        canReviewFeasibility: false,
        canInitiatePhaseB: false,
        canReviewRegulatory: false,
        canRecordMonitoringSurvey: false,
        canManageSchedule: false,
        canApplyDataLoopRefinement: false,
        canGenerateReport: false,
        roleSummary:
          'Authorised regulatory stakeholder read-only view of site records, compliance reports, and version history.',
      };
    case 'Habitat Bank Operator':
    case 'Landowner / Farm Estate':
    case 'Developer':
    case 'Community Land Trust':
    default:
      return {
        isReadOnly: false,
        canCreateOrEditSite: false,
        canRecordBaselineSurvey: false,
        canReviewFeasibility: true,
        canInitiatePhaseB: true,
        canReviewRegulatory: false,
        canRecordMonitoringSurvey: false,
        canManageSchedule: false,
        canApplyDataLoopRefinement: false,
        canGenerateReport: true,
        roleSummary:
          'Client stakeholder view: review feasibility, confirm Phase B transition, track monitoring progress, and access compliance reports.',
      };
  }
}
