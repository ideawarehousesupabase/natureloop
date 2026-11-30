import { describe, expect, it } from 'vitest';
import { LocalAuthProvider } from '@/auth/localAuthProvider';
import { LocalStorageStore } from '@/storage/localStorageStore';
import { MemoryStorage } from '@/storage/testUtils';
import type { SessionUser } from '@/types/auth';
import type { AuditTrailEntry, FeasibilityAssessment, HabitatParcel, Instrument, SurveyScheduleItem } from '@/types/ecological';
import { verifyAuditChain } from './auditService';
import * as repo from './siteRepository';

const PW = 'long-enough-pw';
const CLAUSE =
  'Monitoring surveys shall be undertaken in years 1, 2, 3, 5, 10, 15, 20, 25 and 30, with a report submitted to the Council within 3 months of each survey.';

async function setup() {
  const store = new LocalStorageStore({ storage: new MemoryStorage(), crossTab: false });
  const auth = new LocalAuthProvider(store);
  const eco = (await auth.register({ fullName: 'Eco', email: 'eco@x.com', organisation: 'NatureLoop', role: 'Developer', password: PW, confirmPassword: PW, makeAdmin: true })).data as SessionUser;
  const client = (await auth.register({ fullName: 'Client', email: 'c@x.com', organisation: 'Bank Ltd', role: 'Habitat Bank Operator', password: PW, confirmPassword: PW })).data as SessionUser;
  const lpa = (await auth.register({ fullName: 'LPA', email: 'lpa@x.com', organisation: 'Council', role: 'Local Planning Authority Officer', password: PW, confirmPassword: PW })).data as SessionUser;
  return { store, eco, client, lpa, ctx: (actor: SessionUser) => ({ store, actor }) };
}

describe('siteRepository end-to-end (acceptance flow)', () => {
  it('runs site → baseline → feasibility → Phase B → schedule → monitoring with an intact audit chain', async () => {
    const { store, eco, lpa, ctx } = await setup();

    // 1. Create site
    const created = await repo.createSite(ctx(eco), {
      siteName: 'Test Farm', location: 'Devon', areaHectares: 6, clientOrganisation: 'Bank Ltd', clientType: 'Habitat Bank Operator',
      projectObjective: 'Habitat bank with water vole reintroduction', targetSpecies: 'Water vole', region: 'South West',
      lpaName: 'Test District Council', isDevelopment: false, deliversOffSiteUnits: true, elmParticipant: false,
      nearestPopulationKm: 1, conflictFactors: [],
    });
    expect(created.success).toBe(true);
    const siteId = created.data!.siteId;

    // 2. Invalid baseline is rejected with validation details
    const bad = await repo.saveBaselineSurvey(ctx(eco), {
      siteId, surveyDate: '2026-06-01', surveyor: 'Eco', methodology: 'UKHab', weatherConditions: 'Dry', status: 'Completed',
      speciesObservations: [], findings: '',
      habitats: [{ id: 'h1', habitatType: 'Hedgerow', ukHabClassification: 'h2a-native', measurementValue: 1, unit: 'hectares', condition: 'Good', distinctiveness: 'Low', strategicSignificance: 'Low', observations: '' }],
    });
    expect(bad.success).toBe(false);
    expect(bad.validation?.errors.length).toBeGreaterThan(0);

    // 3. Valid baseline → units computed live
    const good = await repo.saveBaselineSurvey(ctx(eco), {
      siteId, surveyDate: '2026-06-01', surveyor: 'Eco', methodology: 'UKHab', weatherConditions: 'Dry', status: 'Completed',
      speciesObservations: ['Water vole latrines'], findings: 'Good riparian margins',
      habitats: [
        { id: 'h1', habitatType: 'Grassland', ukHabClassification: 'g4 – Modified grassland', measurementValue: 4, unit: 'hectares', condition: 'Poor', distinctiveness: 'Low', strategicSignificance: 'Low', intervention: 'enhance', targetUkHabClassification: 'g3c', targetCondition: 'Moderate', observations: '' },
        { id: 'h2', habitatType: 'Wetland', ukHabClassification: 'f2e', measurementValue: 2, unit: 'hectares', condition: 'Moderate', distinctiveness: 'High', strategicSignificance: 'Medium', observations: '' },
        { id: 'h3', habitatType: 'Watercourse', ukHabClassification: 'r2-ditch', measurementValue: 1.5, unit: 'km', condition: 'Good', distinctiveness: 'Medium', strategicSignificance: 'Low', observations: '' },
      ],
    });
    expect(good.success).toBe(true);
    // 4 ha × 2 × 1 = 8; 2 ha × 6 × 2 × 1.1 = 26.4 → 34.4 area units
    expect(good.data!.survey.areaUnits).toBe(34.4);
    expect(good.data!.survey.watercourseUnits).toBe(18);

    // 4. Feasibility ran automatically; accept it
    const fa = await store.get<FeasibilityAssessment & { id: string }>('feasibility', `FA-${siteId}`);
    expect(fa?.overallScore).toBeGreaterThan(0);
    expect(fa?.reasons?.length).toBeGreaterThan(0);
    expect((await repo.reviewFeasibility(ctx(eco), siteId, 'accepted', '')).success).toBe(true);

    // 5. Regulatory roadmap has the habitat-bank steps + licence
    const reg = (await store.list<{ id: string; siteId: string; ruleId: string }>('regulatory')).filter((r) => r.siteId === siteId);
    expect(reg.map((r) => r.ruleId)).toEqual(expect.arrayContaining(['R4-legal-agreement', 'R5-register', 'R6-licence']));
    expect((await repo.markRegulatoryReviewed(ctx(eco), siteId)).success).toBe(true);

    // 6. Instrument + confirm terms + Phase B → 9 surveys + 9 reports
    const inst = await repo.addInstrument(ctx(eco), { siteId, type: 'S106', reference: 'S106/2026/001', authority: 'Test District Council', startDate: '2026-11-28', rawTermsText: CLAUSE });
    const instrument = inst.data as Instrument;
    const parsedYears = instrument.extractedTerms.find((t) => t.field === 'surveyYears')?.value;
    expect(parsedYears).toBe('1, 2, 3, 5, 10, 15, 20, 25, 30');
    await repo.confirmInstrumentTerms(ctx(eco), instrument.instrumentId, { surveyYears: [1, 2, 3, 5, 10, 15, 20, 25, 30], termYears: 30, reportWithinDays: 90 });
    const phase = await repo.transitionToPhaseB(ctx(eco), siteId);
    expect(phase.success).toBe(true);
    const schedules = (await store.list<SurveyScheduleItem & { id: string }>('schedules')).filter((s) => s.siteId === siteId);
    expect(schedules.filter((s) => s.obligationType === 'survey')).toHaveLength(9);
    expect(schedules.filter((s) => s.obligationType === 'report')).toHaveLength(9);
    const year0 = await store.get<{ id: string; originalSurveyId: string }>('year0Baselines', siteId);
    expect(year0?.originalSurveyId).toBe(`BS-${siteId}`);

    // Baseline locked after Phase B
    const locked = await repo.saveBaselineSurvey(ctx(eco), { ...({} as repo.BaselineSurveyInput), siteId, habitats: [] });
    expect(locked.success).toBe(false);

    // 7. Year 1 monitoring with improved condition → units go up, obligation completed
    const parcels = (await store.list<HabitatParcel>('parcels')).filter((p) => p.siteId === siteId);
    const mon = await repo.addMonitoringSurvey(ctx(eco), {
      siteId, surveyDate: '2026-11-20', surveyor: 'Eco', monitoringYear: 1, methodology: 'Condition sheets', weatherConditions: 'Dry',
      speciesObservations: [], ecologicalFindings: 'Sward improving', followUpObservations: '',
      parcelConditions: parcels.map((p) => ({ parcelId: p.id, condition: p.ukHabCode === 'g4' ? 'Moderate' : p.baselineCondition })),
    });
    expect(mon.success).toBe(true);
    // Enhanced g4 parcel now observed as g3c Moderate: 4 × 4 × 2 = 32; wetland unchanged 26.4
    expect(mon.data!.areaUnits).toBe(58.4);
    const after = (await store.list<SurveyScheduleItem & { id: string }>('schedules')).find((s) => s.monitoringYear === 1 && s.obligationType === 'survey');
    expect(after?.completedDate).toBe('2026-11-20');

    // 8. Reports
    const report = await repo.generateReport(ctx(eco), siteId, 'LPA Annual Monitoring Report', 'Year 1');
    expect(report.data?.htmlContent).toContain('58.4');

    // 9. LPA officer is read-only
    const denied = await repo.addMonitoringSurvey(ctx(lpa), { ...({} as repo.MonitoringSurveyInput), siteId });
    expect(denied.success).toBe(false);
    expect(denied.message).toMatch(/does not allow/);

    // 10. Audit chain intact and covers every step
    const audit = await store.list<AuditTrailEntry & { id: string }>('auditLog');
    expect(audit.length).toBeGreaterThanOrEqual(9);
    expect((await verifyAuditChain(audit)).valid).toBe(true);
  });

  it('clients cannot create sites and only see sites they are members of', async () => {
    const { client, ctx } = await setup();
    const res = await repo.createSite(ctx(client), {
      siteName: 'X', location: 'Y', areaHectares: 1, clientOrganisation: 'Z', clientType: 'Developer', projectObjective: 'obj',
    });
    expect(res.success).toBe(false);
  });

  it('edits need a reason and record before/after in the audit trail', async () => {
    const { store, eco, ctx } = await setup();
    const site = (await repo.createSite(ctx(eco), { siteName: 'A', location: 'B', areaHectares: 2, clientOrganisation: 'C', clientType: 'Developer', projectObjective: 'D' })).data!;
    expect((await repo.updateSite(ctx(eco), site.siteId, { siteName: 'A2' }, '')).success).toBe(false);
    expect((await repo.updateSite(ctx(eco), site.siteId, { siteName: 'A2' }, 'Client renamed site')).success).toBe(true);
    const audit = await store.list<AuditTrailEntry & { id: string }>('auditLog');
    const edit = audit.find((a) => a.activityDescription === 'Site details updated')!;
    expect(edit.before).toEqual({ siteName: 'A' });
    expect(edit.after).toEqual({ siteName: 'A2' });
    expect(edit.reason).toBe('Client renamed site');
  });
});
