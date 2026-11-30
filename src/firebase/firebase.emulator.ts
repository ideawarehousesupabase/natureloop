// @vitest-environment node
/**
 * End-to-end test of the Firestore backend (Firestore CRUD login + data store + rules) against the
 * local Firestore emulator — never the live project.  Run with:  npm run test:emulator
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDocs,
  initializeFirestore,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, describe, expect, it } from 'vitest';
import { FirestoreAuthProvider } from '@/auth/firestoreAuthProvider';
import { verifyAuditChain } from '@/services/auditService';
import * as repo from '@/services/siteRepository';
import { FirestoreStore } from '@/storage/firestoreStore';
import { MemoryStorage } from '@/storage/testUtils';
import type { SessionUser } from '@/types/auth';
import type { AuditTrailEntry, HabitatParcel, SpeciesRecord, SurveyScheduleItem } from '@/types/ecological';

const PROJECT = 'demo-natureloop';
const PW = 'emulator-pass-123';
const CLAUSE =
  'Monitoring surveys shall be undertaken in years 1, 2, 3, 5, 10, 15, 20, 25 and 30, with a report submitted to the Council within 3 months of each survey.';

const apps: FirebaseApp[] = [];

/** One "browser": its own Firestore connection, data store, login provider and device session. */
function device(name: string) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'emulator-key' }, name);
  apps.push(app);
  const db: Firestore = initializeFirestore(app, { ignoreUndefinedProperties: true });
  connectFirestoreEmulator(db, '127.0.0.1', 18080);
  const store = new FirestoreStore(db);
  const auth = new FirestoreAuthProvider(db, new MemoryStorage());
  return {
    db,
    store,
    auth,
    async signIn(email: string, password = PW): Promise<SessionUser> {
      const r = await auth.signIn({ email, password });
      expect(r.success, r.message).toBe(true);
      store.setSessionUser(r.data!.id);
      await store.whenReady(r.data!.id);
      return r.data!;
    },
  };
}

async function waitFor(check: () => boolean, label: string, ms = 10000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error(`Timed out waiting for: ${label}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function denied(p: Promise<unknown>) {
  await expect(p).rejects.toMatchObject({ code: 'permission-denied' });
}

const reg = (email: string, role: SessionUser['role'], makeAdmin = false) => ({
  fullName: email.split('@')[0],
  email,
  organisation: 'Org',
  role,
  password: PW,
  confirmPassword: PW,
  makeAdmin,
});

afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
});

describe('Firestore backend with Firestore CRUD login (emulator)', () => {
  const eco = device('eco');
  const bank = device('bank');
  const lpa = device('lpa');
  let ecoUser: SessionUser;
  let bankUser: SessionUser;
  let lpaUser: SessionUser;
  let siteId = '';

  it('registers accounts: first becomes admin, staff roles and duplicate emails are refused', async () => {
    expect(await eco.auth.isFirstAccount()).toBe(true);
    const a = await eco.auth.register(reg('eco@test.dev', 'Developer', true));
    expect(a.success, a.message).toBe(true);
    expect(a.data?.role).toBe('NatureLoop Ecologist');

    const b = await bank.auth.register(reg('bank@test.dev', 'Habitat Bank Operator', true));
    expect(b.data?.role).toBe('Habitat Bank Operator');
    expect((await lpa.auth.register(reg('lpa@test.dev', 'Local Planning Authority Officer'))).success).toBe(true);

    expect((await lpa.auth.register(reg('surveyor@test.dev', 'Field Surveyor'))).success).toBe(false);
    const dup = await lpa.auth.register(reg('ECO@test.dev', 'Developer'));
    expect(dup.success).toBe(false);
    expect(dup.message).toMatch(/already registered/);
  });

  it('signs in with the stored password hash and keeps the session on the device', async () => {
    expect((await bank.auth.signIn({ email: 'bank@test.dev', password: 'wrong-password' })).success).toBe(false);
    ecoUser = await eco.signIn('eco@test.dev');
    bankUser = await bank.signIn('bank@test.dev');
    lpaUser = await lpa.signIn('lpa@test.dev');
    expect((await eco.auth.getCurrentUser())?.id).toBe(ecoUser.id);
  });

  it('password records cannot be listed, and the admin record cannot be changed', async () => {
    await denied(getDocs(collection(bank.db, 'credentials')));
    await denied(updateDoc(doc(bank.db, 'appMeta', 'bootstrap'), { adminUid: bankUser.id }));
  });

  it('ecologist runs the Phase A → Phase B flow through the real repository', async () => {
    const ctx = { store: eco.store, actor: ecoUser };
    const created = await repo.createSite(ctx, {
      siteName: 'Cloud Farm', location: 'Devon', areaHectares: 6, clientOrganisation: 'Bank Ltd', clientType: 'Habitat Bank Operator',
      projectObjective: 'Habitat bank', targetSpecies: 'Water vole', region: 'South West', lpaName: 'Council', isDevelopment: false,
      deliversOffSiteUnits: true, elmParticipant: false, nearestPopulationKm: 1, conflictFactors: [],
    });
    expect(created.success, created.message).toBe(true);
    siteId = created.data!.siteId;

    const baseline = await repo.saveBaselineSurvey(ctx, {
      siteId, surveyDate: '2026-06-01', surveyor: 'Eco', methodology: 'UKHab', weatherConditions: 'Dry', status: 'Completed',
      speciesObservations: [], findings: '',
      habitats: [
        { id: 'h1', habitatType: 'Grassland', ukHabClassification: 'g4', measurementValue: 4, unit: 'hectares', condition: 'Poor', distinctiveness: 'Low', strategicSignificance: 'Low', intervention: 'enhance', targetUkHabClassification: 'g3c', targetCondition: 'Moderate', observations: '' },
        { id: 'h2', habitatType: 'Wetland', ukHabClassification: 'f2e', measurementValue: 2, unit: 'hectares', condition: 'Moderate', distinctiveness: 'High', strategicSignificance: 'Medium', observations: '' },
      ],
    });
    expect(baseline.success, baseline.message).toBe(true);
    expect(baseline.data!.survey.areaUnits).toBe(34.4);

    expect((await repo.reviewFeasibility(ctx, siteId, 'accepted', '')).success).toBe(true);
    expect((await repo.markRegulatoryReviewed(ctx, siteId)).success).toBe(true);
    const inst = await repo.addInstrument(ctx, { siteId, type: 'S106', reference: 'S106/1', authority: 'Council', startDate: '2026-11-30', rawTermsText: CLAUSE });
    await repo.confirmInstrumentTerms(ctx, inst.data!.instrumentId, { surveyYears: [1, 2, 3, 5, 10, 15, 20, 25, 30], termYears: 30, reportWithinDays: 90 });
    expect((await repo.transitionToPhaseB(ctx, siteId)).success).toBe(true);
    expect(eco.store.peek<SurveyScheduleItem & { id: string }>('schedules').filter((s) => s.siteId === siteId)).toHaveLength(18);

    await repo.addSpeciesRecords(ctx, siteId, [
      { speciesName: 'Badger', scientificName: 'Meles meles', eventDate: '2026-06-01', occurrenceStatus: 'present', recordedBy: 'Eco', latitude: 50.71, longitude: -3.53, gridReference: 'SX 9123 4567', isSensitive: true },
    ]);
  });

  it('clients only load sites they have been added to; sensitive coordinates are not loaded for them', async () => {
    expect(bank.store.peek('sites')).toHaveLength(0);
    expect((await repo.setSiteMembers({ store: eco.store, actor: ecoUser }, siteId, [ecoUser.id, bankUser.id, lpaUser.id])).success).toBe(true);
    await waitFor(() => bank.store.peek('sites').length === 1, 'bank sees the site');
    await waitFor(() => bank.store.peek<HabitatParcel>('parcels').length === 2, 'bank sees parcels');
    await waitFor(() => bank.store.peek('speciesRecords').length === 1, 'bank sees the species record');
    const badger = bank.store.peek<SpeciesRecord & { id: string }>('speciesRecords')[0];
    expect(badger.latitude).toBeUndefined();
    expect(badger.gridReference).toBe('SX9123');
    expect(eco.store.peek<SpeciesRecord & { id: string }>('speciesRecords')[0].latitude).toBe(50.71);
  });

  it('a client can generate a report and the audit chain stays intact across users', async () => {
    const res = await repo.generateReport({ store: bank.store, actor: bankUser }, siteId, 'Feasibility Report', '2026');
    expect(res.success, res.message).toBe(true);
    await waitFor(
      () => eco.store.peek<AuditTrailEntry & { id: string }>('auditLog').some((a) => a.performedByUid === bankUser.id),
      'eco sees the client audit entry'
    );
    expect((await verifyAuditChain(await eco.store.list<AuditTrailEntry & { id: string }>('auditLog'))).valid).toBe(true);
  });

  it('the app refuses role-restricted actions for clients and LPA officers', async () => {
    const asBank = await repo.createSite({ store: bank.store, actor: bankUser }, { siteName: 'X', location: 'Y', areaHectares: 1, clientOrganisation: 'Z', clientType: 'Developer', projectObjective: 'o' });
    expect(asBank.success).toBe(false);
    await waitFor(() => lpa.store.peek('sites').length === 1, 'lpa sees the site');
    const asLpa = await repo.setSiteMembers({ store: lpa.store, actor: lpaUser }, siteId, [lpaUser.id]);
    expect(asLpa.success).toBe(false);
  });

  it('nobody can edit or delete audit history, even bypassing the app', async () => {
    const first = eco.store.peek<AuditTrailEntry & { id: string }>('auditLog')[0];
    await denied(updateDoc(doc(bank.db, 'auditLog', first.id), { details: 'tampered' }));
    await denied(deleteDoc(doc(bank.db, 'auditLog', first.id)));
    await denied(deleteDoc(doc(bank.db, 'sites', siteId)));
  });

  it('admin temporary password forces a change at next sign-in', async () => {
    expect((await eco.auth.setTemporaryPassword(ecoUser, bankUser.id, 'temporary-pass-9')).success).toBe(true);
    const r = await bank.auth.signIn({ email: 'bank@test.dev', password: 'temporary-pass-9' });
    expect(r.data?.mustChangePassword).toBe(true);
    expect((await bank.auth.changePassword('temporary-pass-9', 'brand-new-pass-1')).success).toBe(true);
    expect((await bank.auth.signIn({ email: 'bank@test.dev', password: 'brand-new-pass-1' })).data?.mustChangePassword).toBe(false);
  });
});
