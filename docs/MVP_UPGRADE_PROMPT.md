# NatureLoop — Prototype → MVP Upgrade Prompt

> Copy everything below the line into your coding agent (Claude Code, Cursor, etc.) from the `natureloop/` project root.

---

## ROLE

You are a senior full-stack engineer upgrading the **NatureLoop** prototype into a working **MVP**. NatureLoop is a UK Biodiversity Net Gain (BNG) and species-recovery platform that runs one persistent, versioned site record from **Phase A: Feasibility** to **Phase B: 30-year Monitoring and Compliance**.

Read the whole codebase before you change anything. Keep the existing visual design, layout, routes, components and en-GB wording. Your job is to replace everything underneath the UI: data, authentication, persistence and calculations.

## SCOPE DEFINITION (non-negotiable)

| | Prototype (current) | MVP (target) |
|---|---|---|
| Data | Hard-coded mock data in `src/data/*` and `SiteContext` | **No mock records anywhere.** All records come from user input (manual forms or CSV upload) and are saved in the browser's **localStorage** through a storage adapter |
| Auth | Demo `localStorage` auth with in-browser PBKDF2 | **Keep localStorage auth for now**, hardened: role restrictions, admin role assignment, session expiry, all behind an `AuthProvider` interface |
| Outputs | Canned results whatever the input | **Real-time outputs** computed from the user's inputs by deterministic **rule-based engines**, pushed live to the UI through store subscriptions, including across open tabs |
| "AI" | Simulated | **No AI/LLM/ML API calls.** Rule-based engines *imitate* AI behaviour: each returns a score, a band, a confidence level and a plain-English explanation of why. A real AI model can replace an engine later behind the same interface |
| Persistence | Lost on refresh, or not saved at all | Every create, update or transition is saved to localStorage, survives a refresh, is versioned and is written to the audit log |
| Backend | None | **Still none in the MVP.** Firebase (Auth + Firestore) comes later. The code must be structured so that switch means writing one new adapter, not rewriting pages (see "LATER: MIGRATING TO FIREBASE") |

**Reference data is not mock data.** Lookup tables stay as versioned config files in the repo: UKHab habitat list, metric multipliers, species profiles, regulatory rules. Sample *records* (sites, surveys, reports, schedules, audit entries) must be removed.

## TECH STACK

- Keep: React 19, Vite 6, TypeScript, Tailwind 4, react-router-dom 7, recharts, lucide-react, the existing `components/ui/*`.
- Add:
  - `papaparse` (CSV parsing)
  - `zod` (input and CSV validation, and validating data read back from storage)
  - `leaflet` + `react-leaflet` (real map)
  - `@turf/turf` (area and length calculations)
  - `exceljs` (XLSX export)
  - `jszip` (full-record export and backup)
  - `vitest` + `jsdom` (tests)
- **Do not install `firebase` yet.**
- Env vars, read from `import.meta.env`, with `.env.example` updated:
  `VITE_AUTH_PROVIDER=local` (already exists) and `VITE_DATA_PROVIDER=local`. Later these become `firebase`.

## TARGET CODE STRUCTURE

Split the 1,379-line `src/context/SiteContext.tsx` into layers:

```
src/
  storage/             DataStore.ts (the adapter INTERFACE every repository uses),
                       localStorageStore.ts (the only implementation for now),
                       keys.ts (key naming), migrations.ts (schema version upgrades),
                       storeEvents.ts (subscribe/notify + cross-tab sync), quota.ts (usage meter)
  auth/                AuthProvider.ts (INTERFACE), localAuthProvider.ts (current localStorage auth,
                       hardened), passwordHash.ts (moved from utils, kept for local provider only)
  services/            authService.ts (calls the active AuthProvider), siteRepository.ts, surveyRepository.ts,
                       instrumentRepository.ts, scheduleRepository.ts, reportRepository.ts,
                       auditService.ts, csvImportService.ts, exportService.ts
  engines/             PURE, deterministic, framework-free TypeScript. No storage or React imports.
    metric/            biodiversityMetricEngine.ts
    validation/        dataQualityEngine.ts
    feasibility/       habitatSuitabilityEngine.ts
    regulatory/        regulatoryPathwayEngine.ts
    scheduler/         instrumentTermParser.ts, obligationScheduler.ts
    trajectory/        habitatTrajectoryEngine.ts
    dataloop/          dataLoopEngine.ts
    engineTypes.ts     common EngineResult<T> interface
  config/              ukhabHabitats.json, metricMultipliers.v1.json, speciesProfiles.json,
                       regulatoryRules.json, surveySeasons.json, engineVersions.ts
  hooks/               useSites, useSite(siteId), useSurveys, useSchedule, useReports, useAuditTrail ...
                       (all built on DataStore.subscribe so the UI updates live)
  context/             AuthContext.tsx (uses AuthProvider), SiteContext.tsx (thin: selected site + hooks)
  pages/ components/   existing UI, wired to hooks instead of mock arrays
public/templates/      CSV templates (headers + one commented example row)
```

Every engine exports a function with this shape:

```ts
interface EngineResult<T> {
  output: T;
  score?: number;             // 0–100 where applicable
  band?: string;              // e.g. 'Good' | 'Moderate' | 'Low'
  confidence: 'High' | 'Medium' | 'Low';   // based on how complete the inputs are
  reasons: string[];          // plain-English explanation, shown in the UI as "Why this result"
  warnings: string[];
  engineId: string;           // e.g. 'habitat-suitability'
  engineVersion: string;      // e.g. '1.0.0'; stored with every output
  inputsHash: string;         // SHA-256 of normalised inputs, for reproducibility
  computedAt: string;
}
```

In the UI, label each engine output as "NatureLoop Assessment Engine v1.0 (rule-based)" and show the reasons and confidence. That is what makes it read like an AI result while staying transparent.

## STORAGE LAYER (localStorage now, Firestore later)

**Rule:** pages, hooks and repositories never touch `localStorage` directly. Only `localStorageStore.ts` does. Everything else talks to this interface, which is shaped like Firestore on purpose:

```ts
interface DataStore {
  get<T>(path: string): Promise<T | null>;                     // 'sites/abc' or 'sites/abc/parcels/p1'
  list<T>(collectionPath: string, query?: Query): Promise<T[]>; // 'sites' or 'sites/abc/surveys'
  set<T>(path: string, data: T): Promise<void>;
  update<T>(path: string, patch: Partial<T>): Promise<void>;
  remove(path: string): Promise<void>;
  runTransaction<R>(fn: (tx: Transaction) => Promise<R>): Promise<R>; // all-or-nothing multi-write
  subscribe<T>(pathOrCollection: string, cb: (data: T) => void): Unsubscribe; // live updates
}
```

`localStorageStore` requirements:
- **Keys:** one key per collection, `natureloop:v1:<collectionPath>`, holding a JSON object of `{ [docId]: doc }`. For example, `natureloop:v1:sites` and `natureloop:v1:sites/abc/parcels`.
- **Schema version:** keep a `natureloop:schemaVersion` key, and run `migrations.ts` on app start.
- **Validation on read:** check data read from storage with zod. Corrupt entries are quarantined to `natureloop:v1:_quarantine` with a visible warning, never silently dropped.
- **`runTransaction`:** stage every change in memory and write all affected keys only if every step succeeds. On failure, restore the previous values of every touched key.
- **`subscribe`:** an in-app event emitter fires after each committed write. Also listen to the browser `storage` event so a second open tab updates live.
- **Async everywhere:** return Promises even though localStorage is synchronous, so the Firestore adapter can be dropped in later without changing callers.
- **IDs:** use `crypto.randomUUID()`. Timestamps are ISO strings.
- **Size budget:** localStorage holds only about 5 MB per browser.
  - Simplify GeoJSON on import (turf `simplify`, ~1 m tolerance) and cap each geometry at 200 KB.
  - Don't persist generated report HTML or XLSX. Store report metadata plus the inputs, and regenerate the file on demand.
  - Show a storage usage meter in Settings, and warn at 70% and 90%.
  - If a write would exceed the quota, catch `QuotaExceededError` and show "Storage full — export a backup and remove old data". Never lose data silently.
- **Backup and restore (Settings page):** "Download backup" exports every `natureloop:*` key as one JSON file. "Restore backup" validates and imports it. This is the user's safety net, because clearing browser data deletes everything.
- **Make it visible:** put a banner in Settings, and a one-time notice after login, saying data is saved in this browser only and is not shared between devices or users on different computers.

## DATA MODEL (collection paths — identical when moved to Firestore)

```
users/{uid}                     fullName, email, organisation, role, createdAt, status
organisations/{orgId}           name, type, memberUids[]
sites/{siteId}                  siteRef (NL-YYYY-####), siteName, location, gridReference, lpaName,
                                nationalCharacterArea, areaHectares (computed), clientOrganisation,
                                clientType, projectObjective, currentPhase, targetSpecies[],
                                accessConstraints, monitoringTermYears, projectStartDate,
                                status flags…, memberUids[], memberRoles{uid: role},
                                currentVersion, boundaryGeoJSON (string), createdBy, createdAt
sites/{siteId}/parcels/{id}     parcelCode, module ('area'|'hedgerow'|'watercourse'), ukHabCode,
                                broadHabitat, measurementValue, unit, baselineCondition,
                                currentCondition, strategicSignificance, interventionType
                                ('retain'|'enhance'|'create'|'lose'), targetHabitatCode,
                                targetCondition, geometryGeoJSON?, observations
sites/{siteId}/surveys/{id}     type ('baseline'|'monitoring'), monitoringYear, surveyDate, surveyor,
                                methodology, weather, findings, parcelConditions[{parcelId, condition,
                                criteriaPassed[]}], linkedScheduleId?, versionNumber
sites/{siteId}/speciesRecords/{id}      speciesName, scientificName, date, status, count, isSensitive
sites/{siteId}/sensitiveLocations/{id}  lat, lng (protected species only; stricter rules)
sites/{siteId}/instruments/{id}  type ('S106'|'ConservationCovenant'|'HMMP'|'SpeciesLicence'|'ELM'),
                                reference, authority, startDate, rawTermsText, extractedTerms{…},
                                termsConfirmedBy?, termsConfirmedAt?
sites/{siteId}/obligations/{id}  scheduled surveys/reports generated by the scheduler engine
sites/{siteId}/feasibility/{id}  engine output + reviewer decision
sites/{siteId}/metricRuns/{id}   full metric engine output per run (baseline, Year N)
sites/{siteId}/regulatory/{id}   regulatory pathway engine output
sites/{siteId}/reports/{id}      report metadata + generated HTML; exports created on demand
sites/{siteId}/versions/{n}      append-only snapshot of the site record at version n
sites/{siteId}/dataLoop/{id}     predicted vs observed deviations and proposed refinements
auditLog/{eventId}              siteId, action, entityPath, before?, after?, performedBy, role,
                                timestamp, reason, prevHash, hash   (append-only)
engineConfig/{engineId}         active version + parameter overrides applied by the data loop
csvImports/{id}                 file name, template type, row counts, errors, importedBy, at
```

Every write goes through a repository function that commits, in one `runTransaction`, the change, a new `versions` snapshot (when the site record changes) and an `auditLog` entry. Each audit entry stores `prevHash` and `hash = SHA-256(prevHash + canonical JSON of entry)`, so the trail is tamper-evident. Add a "Verify audit chain" button on the Audit Trail page.

## ACCESS CONTROL (enforced in the repository layer) — must be tested

With localStorage there is no server, so access control lives in one module, `services/accessControl.ts`. **Every** repository call goes through it before touching the `DataStore`, and the UI hides what the role can't do. Write it as the same rule set that will later become `firestore.rules`.

- Users can edit only their own profile, but **cannot change their own `role`**.
- Self-registration may choose only client roles: Habitat Bank Operator, Landowner / Farm Estate, Developer, Community Land Trust, Local Planning Authority Officer.
  - **NatureLoop Ecologist** and **Field Surveyor** are granted by an ecologist on the admin screen.
  - The very first account created in a fresh browser is offered "Make this the NatureLoop admin (Ecologist) account", once only.
- A site and its subcollections are visible only when the current user's id is in `site.memberUids`. Ecologists see all sites.
- Write permissions follow the existing `src/utils/rolePermissions.ts` matrix.
- Local Planning Authority Officer is read-only on everything. Any write attempt throws `AccessDeniedError`.
- `auditLog` and `versions`: append only. The repository exposes no update or delete for them.
- `sensitiveLocations`: returned only to NatureLoop Ecologist and Field Surveyor members. Everyone else gets the species record without coordinates, and the map shows those species only as a 1 km grid square.
- Vitest tests cover each role against each repository action.
- **Be honest in a code comment and in the README:** this is client-side access control. Anyone with browser dev tools can read or edit localStorage. It is fine for a single-machine MVP and demos, and becomes real security only when the Firebase rules are deployed.

## FEATURE WORK, PAGE BY PAGE

### 1. Authentication (`Login`, `Register`, `ProtectedRoute`, `AuthContext`)
- **Keep the existing localStorage auth** (PBKDF2 hashing in `passwordHash.ts`), but move it behind an `AuthProvider` interface: `register`, `signIn`, `signOut`, `getCurrentUser`, `onAuthChange`, `updateRole`, `resetPassword`. Firebase Auth will implement the same interface later.
- Store users under the `users` collection through the `DataStore`, not a separate ad-hoc key. Never store or log plain-text passwords.
- **Sessions:** a session token with an 8-hour expiry, refreshed on activity. Sign out clears it. `ProtectedRoute` redirects to login when it expires.
- **Limits:** 5 failed sign-ins → 5-minute lockout. Minimum password length 10.
- **Password reset:** there's no email server, so an Ecologist can set a temporary password for a user from the admin screen. Keep the "reset by email" button wired to `AuthProvider.resetPassword`, which shows "available after the Firebase switch" for now.
- Add `/admin/users` (Ecologist only): list users, assign roles, add users to sites.
- Add a "switch user" shortcut on the login page that lists accounts registered in this browser, for demos. Each still needs its password.

### 2. Site Records (`SiteRecords`) — Element A
- Create and edit a site by manual form **or** by CSV (`sites.csv`). Boundary by GeoJSON/KML upload or by drawing on the Leaflet map.
- `areaHectares` is **computed** from the boundary with turf, never typed in. If a typed area differs from the computed one by more than 5%, show a warning.
- Auto-generate `siteRef`. Every edit creates a version and an audit entry, and asks for a "reason for change".
- Habitat parcels: add manually or via `habitat_parcels.csv`; each parcel optionally has geometry.
- Replace `SimulatedGisMap` with a real Leaflet map (OSM tiles): site boundary, parcels coloured by broad habitat, a condition legend, species markers (sensitivity rules apply). If there's no geometry, fall back to a schematic list view.

### 3. Baseline Surveys (`BaselineSurveys`) — Element B input
- Enter a survey manually (per-parcel condition, methodology, weather, surveyor, species observations) or by CSV (`baseline_survey.csv`).
- On save, run `dataQualityEngine` and then `biodiversityMetricEngine`. The baseline units (area / hedgerow / watercourse) appear immediately and are stored as a `metricRuns` document.
- Replace every `illustrative*Units` field with computed values. **Remove the word "illustrative" from the codebase.**

### 4. Feasibility (`Feasibility`) — Phase A
- The user selects target species or habitat goals. `habitatSuitabilityEngine` produces habitat suitability, connectivity, climate suitability, ecological conflict risk, an overall score, a recommendation, reasons and confidence.
- An ecologist reviews: accept or override with a written justification. The override is stored next to the engine output, never replacing it.
- Show any active data-loop refinements that affected the score ("adjusted by portfolio learning: …").

### 5. Regulatory Pathway (`RegulatoryPathway`) — compliance roadmap
- `regulatoryPathwayEngine` takes the site's attributes (client type, objective, area, development or habitat bank, on-site or off-site, target species, ELM participation, instruments present) and outputs:
  - required frameworks and instruments
  - which metric applies (statutory vs small sites)
  - whether a Natural England species licence is needed
  - an ordered roadmap with indicative timelines
  - missing information
- Results update live when site data changes. An ecologist marks each item reviewed.

### 6. Phase Transition — Element B core
- A "Proceed to Phase B" action (role-gated, with a confirmation dialog) creates the **Year 0 baseline**. This is a *reference* to the approved baseline survey version plus its metric run, not a re-entry.
- It switches the site to Phase B, generates the obligation schedule (step 8) and writes a version and an audit entry.
- Block the transition, with clear reasons, if the baseline is incomplete or fails validation.

### 7. Monitoring (`Monitoring`) — Phase B
- Record monitoring surveys per monitoring year, manually or by CSV (`monitoring_survey.csv`). Each survey links to a scheduled obligation.
- On save, the metric engine recalculates. Show current units vs baseline vs target, % net gain per module, and whether the 10% requirement is met.
- `habitatTrajectoryEngine` labels each parcel "On track / At risk / Off track" against its expected condition curve, and projects a target-condition year.
- Update the charts (`BiodiversityMetricChart`, `PhaseDistributionChart`) from live data.

### 8. Survey Schedule (`SurveySchedule`) — Element E
- Instruments: enter the reference, type and start date, and paste the monitoring clause text from the S106 / covenant / HMMP / licence.
- `instrumentTermParser` extracts terms from the text: monitoring years, frequency, report deadlines, survey season, term length, notice periods. Each term carries the matched text and a confidence level.
- The user must **confirm or edit** the extracted terms. Show the source text highlighted next to each term.
- `obligationScheduler` turns confirmed terms into dated obligations:
  - survey windows adjusted to valid seasons from `surveySeasons.json`
  - report-due dates
  - status `Upcoming / Due soon (≤30 days) / Overdue / Completed`, computed live from today's date
- Show an in-app alert banner and an "Upcoming 90 days" panel. Export to `.ics`.

### 9. Data Loop (`DataLoop`) — Element C
- After each monitoring survey, `dataLoopEngine` compares predicted against observed condition per parcel and habitat type, and records the deviation.
- When the same habitat type and species show a consistent deviation across at least 3 observations (portfolio-wide, anonymised), it proposes a bounded parameter adjustment (max ±10% per cycle) to the suitability or trajectory engine, with reasons.
- An ecologist approves or rejects. Approved changes create a new `engineConfig` version. Future outputs record which config version they used. Nothing changes silently.

### 10. Reports & Multi-standard Export (`Reports`) — Element D
- Rewrite `reportGenerator.ts` to build reports **only** from stored data (via repositories) for the selected site and period. Rename `buildDemonstrationReport` accordingly.
- Report types, built from one dataset:
  1. **Feasibility Report** (HTML → print-to-PDF)
  2. **Defra Statutory Biodiversity Metric–aligned export**: XLSX with sheets for baseline area habitats, hedgerows, watercourses, post-intervention, a headline results summary and a trading-rules check, with column order mirroring the Defra metric input sheets
  3. **ELM-aligned summary** (XLSX/CSV: parcel, habitat, action, area, condition change)
  4. **Natural England–aligned species record export** (CSV in Darwin Core-style columns: scientificName, eventDate, decimalLatitude/Longitude or gridReference, recordedBy, occurrenceStatus, individualCount)
  5. **LPA Annual Monitoring Report** (HTML/PDF)
  6. **GeoJSON** of site and parcels (data portability)
- Every generated report stores `engineVersion`s, `metricRunId`, version number, generator and timestamp, and writes an audit entry.
- Add **"Export full site record"**: a ZIP of all JSON + GeoJSON + CSV, to meet the data-ownership commitment.

### 11. Audit Trail (`AuditTrail`) — Element F
- Live list from `auditLog`, filterable by site, user, action and date. Show a before/after diff for each entry.
- Version history viewer: open any `versions/{n}` read-only and compare two versions.
- The "Verify audit chain" check reports any break in the hash chain.

### 12. Dashboard (`Dashboard`)
All KPIs computed live from stored data (via repositories) for the sites the user can see:
- active sites by phase
- sites meeting 10% net gain
- total baseline vs current units
- obligations due in 30/90 days and overdue
- feasibility-to-monitoring conversion rate
- recent audit activity

### 14. Settings (new page, `/settings`, linked from the Sidebar)
- Storage usage meter.
- Download backup and restore backup.
- The "data is stored in this browser only" notice.
- Ecologists only: "Clear all NatureLoop data", which requires typing `DELETE` and first offers a backup download.

### 13. Landing page
Keep it as marketing content. It may describe the product, but must not show fake numbers presented as live data.

## RULE-BASED ENGINE SPECIFICATIONS

**Engine-wide rule:** all numeric parameters live in `src/config/*.json` with a `version` and `source` field, never hard-coded in logic.

> ⚠️ Every value below must be checked against the current **Defra Statutory Biodiversity Metric user guide and calculation tool** before production use. Build the engine so that updating values is a config change only.

### A. `biodiversityMetricEngine` (deterministic)
- **Area habitat units** = area (ha) × distinctiveness score × condition score × strategic significance multiplier.
- **Hedgerow units** = length (km) × distinctiveness × condition × strategic significance. **Watercourse units** use the same shape in km, plus watercourse-specific multipliers from config.
- **Distinctiveness scores:** Very High 8, High 6, Medium 4, Low 2, Very Low 0.
- **Condition scores:** Good 3, Fairly Good 2.5, Moderate 2, Fairly Poor 1.5, Poor 1, N/A (condition assessment not applicable) 1.
- **Strategic significance:** High 1.15, Medium 1.10, Low 1.0.
- **Created habitat:** units × difficulty multiplier (Low 1.0, Medium 0.67, High 0.33, Very High 0.1) × temporal multiplier (`1 / 1.035^yearsToTargetCondition`, years from `ukhabHabitats.json`).
- **Enhanced habitat:** baseline units + (target units − baseline units) × difficulty × temporal.
- **Off-site spatial risk:** same LPA/NCA 1.0, neighbouring 0.75, further 0.5.
- **Net change and net gain % per module:** `(post − baseline) / baseline × 100`. `meets10Percent` is checked **per module**.
- **Trading rules check:** losses of Very High → bespoke compensation flag; High → same habitat type; Medium → same broad habitat or higher distinctiveness; Low → same or higher distinctiveness. Output pass/fail per loss with reasons.
- **Output:** per-parcel breakdown, module totals, net gain %, trading-rule results and warnings. Golden tests: build at least 5 reference sites by hand in the official Defra tool and assert equality to 2 decimal places.

### B. `dataQualityEngine`
UKHab code exists in config; condition allowed for that habitat; area/length > 0; geometry area vs recorded area within 5%; survey date not in the future and within a valid season; required fields present; duplicate parcel codes. Returns errors (block save) and warnings (allow save).

### C. `habitatSuitabilityEngine` (imitates an AI suitability model)
- `speciesProfiles.json` has one entry per species. Seed it with real ecological requirements, not fake site data, for: black-veined white butterfly (*Aporia crataegi*), water vole, barn owl, Eurasian beaver, pine marten, great crested newt, hazel dormouse, white stork. Each entry contains: required and preferred UKHab broad habitats with weights, minimum suitable patch area, max dispersal distance, connectivity needs, climate band (by region), conflict factors (roads, predators, agriculture, flood risk), licence requirement.
- **Habitat suitability** = Σ(weight × matched habitat area share × condition factor) normalised to 0–100.
- **Connectivity** from count and area of suitable parcels and the user-entered distance to the nearest known population vs dispersal distance.
- **Climate** from the region → band lookup.
- **Conflict risk** from user-flagged factors.
- **Overall score** = weighted combination (weights in config). Bands: ≥70 Good, 45–69 Moderate, <45 Low.
- **Confidence** falls with missing inputs.
- Output a recommendation sentence plus 3–6 reasons, e.g. "Riparian habitat covers 18% of the site, above the 10% minimum for water vole."

### D. `regulatoryPathwayEngine`
A decision table in `regulatoryRules.json` (condition → required item, authority, deadline offset, order). For example:
- development + BNG → Biodiversity Gain Plan
- off-site units → S106 or conservation covenant + register on the biodiversity gain site register
- target species listed under WCA 1981 / Habitats Regs 2017, or reintroduction → Natural England licence
- SFI participant → ELM reporting
- small site → small sites metric

Output an ordered roadmap with reasons and a missing-information list.

### E. `instrumentTermParser` (imitates AI document extraction)
- Regex and keyword patterns (in config) for phrases such as:
  - "years 1, 2, 3, 5, 10, 15, 20, 25 and 30"
  - "annually for the first five years"
  - "every (two|three|five) years thereafter"
  - "for a period of (\d+) years"
  - "within (\d+) (days|weeks|months) of"
  - "by (\d{1,2}) (January…December)"
  - "between (month) and (month)"
- Each extracted term returns `{ field, value, matchedText, startIndex, confidence }`. Unrecognised monitoring clauses produce a warning: "manual entry required".
- **Never auto-apply:** the user confirms.

### F. `obligationScheduler`
From confirmed terms plus the instrument start date, generate obligations for the full term (default 30 years):
- align each survey to the next valid seasonal window for its survey type (`surveySeasons.json`)
- add report-due dates
- recompute status from today's date at render time
- handle edits by regenerating future (not completed) obligations, with an audit entry

### G. `habitatTrajectoryEngine`
Expected condition curve per parcel: linear interpolation from baseline condition score to target condition score over `yearsToTargetCondition`. Compare with the observed score: deviation ≤0.25 On track, ≤0.75 At risk, >0.75 Off track. Project the year target condition is reached.

### H. `dataLoopEngine`
Described in feature 9. Stores deviations, aggregates them by habitat and species, and proposes bounded adjustments needing approval.

## CSV IMPORT (all data-entry pages)

- Templates in `public/templates/`: `sites.csv`, `habitat_parcels.csv`, `baseline_survey.csv`, `monitoring_survey.csv`, `species_records.csv`, `instruments.csv`. Each page gets a "Download template" link.
- Flow: upload → parse (papaparse) → validate each row with zod + `dataQualityEngine` → **preview table** with row-level errors highlighted → user commits valid rows → one `runTransaction` write (all rows or none) → `csvImports` record + audit entry → engines re-run → UI updates live.
- Accept UK date format `DD/MM/YYYY` and ISO dates. Trim whitespace. Match UKHab codes case-insensitively. Reject unknown columns with a clear message.

## REMOVE THE PROTOTYPE LEFTOVERS

- Delete `src/data/*.ts` (sites, habitats, surveys, feasibility, feedback, regulatoryInstruments, reports, surveySchedules, auditTrail, baselineSurveys, monitoringSurveys). Move any genuine *reference* content (UKHab list, regulatory descriptions) into `src/config/*.json` first.
- Remove the in-memory arrays and seed logic from `SiteContext.tsx`, and simulated scheduler text such as "scheduling automation is simulated". Keep `passwordHash.ts` (moved to `src/auth/`); it's used by the local auth provider.
- Remove the old ad-hoc keys `natureloop_users` and `natureloop_session`. Add a migration that moves any existing accounts into the new `users` collection.
- Every list page needs a proper **empty state** ("No sites yet — create one or import a CSV"), loading skeletons and error states.
- **Done check:** a case-insensitive search of `src/` for `mock|illustrative|demonstration|simulated|sample data` returns nothing.

## QUALITY BAR

- TypeScript strict; no `any` in engines or repositories.
- Unit tests (Vitest) for every engine, including metric golden tests and parser cases. Access-control tests for every role. `localStorageStore` tests for transactions, rollback, quota errors, migrations and corrupt-data quarantine.
- `npm run build`, `npm run test` and `npm run lint` pass.
- Responsive design kept. Accessible labels on all form inputs.
- No `localStorage` calls anywhere outside `src/storage/localStorageStore.ts` and `src/auth/localAuthProvider.ts`. A search for `localStorage` must prove it.
- Use en-GB spelling throughout (organisation, licence, colour).
- Do **not** add any AI/LLM SDKs or external AI API calls.

## DELIVERY ORDER (commit after each, with a short summary)

1. `DataStore` interface + `localStorageStore` (transactions, subscribe, cross-tab sync, migrations, quota) + backup/restore, with tests.
2. `AuthProvider` interface + hardened local auth + admin role screen + `accessControl.ts` (with tests).
3. Repositories, audit/version service with hash chain, hooks built on `subscribe`. Split `SiteContext`.
4. Config files + `biodiversityMetricEngine` + `dataQualityEngine` with golden tests.
5. Site Records + Leaflet map + parcels + CSV import framework.
6. Baseline Surveys → live metric results.
7. Feasibility engine + Regulatory pathway engine + their pages.
8. Phase transition + Monitoring + trajectory engine + charts.
9. Instrument parser + obligation scheduler + Survey Schedule page + `.ics`.
10. Reports and multi-standard exports + full-record export.
11. Data loop engine + page. Audit Trail page with diff and chain check. Live Dashboard KPIs.
12. Remove prototype leftovers, add empty states, run the done check, final build/test pass.

## ACCEPTANCE TEST (run end-to-end in the browser via `npm run dev` and report results)

Start with a cleared localStorage.

1. The first registered account is offered the admin option and becomes the ecologist. Register a second, client account. The ecologist creates site "Test Farm", uploads a boundary GeoJSON, and the area is computed.
2. Import `habitat_parcels.csv` (one row deliberately invalid). The preview shows the error and only valid rows are committed.
3. Save a baseline survey. Baseline units appear immediately and match the hand-calculated value.
4. Run feasibility for water vole and get a score, band, reasons and confidence. The ecologist accepts it.
5. The regulatory roadmap lists S106/covenant, gain site registration and a Natural England licence where applicable.
6. Proceed to Phase B. Year 0 references the baseline (no re-entry). Paste the clause "monitoring surveys shall be undertaken in years 1, 2, 3, 5, 10, 15, 20, 25 and 30, with a report submitted to the Council within 3 months of each survey". The parser extracts 9 survey years and a 3-month report deadline. After confirmation, 9 survey and 9 report obligations appear.
7. Record a Year 1 monitoring survey with improved condition. Units, net gain % and the trajectory status update live in a second open browser tab without a refresh.
8. Generate the Defra-aligned XLSX, the LPA report and the species CSV. Values match the on-screen numbers.
9. Log in as an LPA officer added to the site: read-only, no exact sensitive species coordinates, no edit buttons, and calling a repository write directly throws `AccessDeniedError`.
10. Audit Trail shows every step above, and "Verify audit chain" passes. Edit an audit entry by hand in dev tools: the chain check reports the break.
11. Refresh the browser: everything is still there. Download a backup, clear localStorage, restore the backup: everything is back and the audit chain still verifies.

Report back with: what was built, test results, any assumptions made, current storage usage after the test, and every metric/config value that still needs checking against official Defra sources.

## LATER: MIGRATING TO FIREBASE (do not build now — design for it)

When the switch happens, these should be the **only** changes:

1. Add `firebase`. Write `src/storage/firestoreStore.ts` implementing `DataStore`:
   - `get/list/set/update/remove` map to Firestore document calls
   - `runTransaction` maps to `runTransaction` / `writeBatch`
   - `subscribe` maps to `onSnapshot`
2. Write `src/auth/firebaseAuthProvider.ts` implementing `AuthProvider` with Firebase Auth. Real password-reset email starts working here.
3. Turn `accessControl.ts` into `firestore.rules`, with the same rules and the same role tests rewritten for `@firebase/rules-unit-testing`. Keep the client-side checks for the UI.
4. Move protected-species coordinates into the stricter `sensitiveLocations` rules.
5. Write a one-off importer that reads a NatureLoop backup JSON (from Settings → Download backup) and writes it to Firestore. The collection paths are already identical. Re-verify the audit chain after import.
6. Set `VITE_AUTH_PROVIDER=firebase` and `VITE_DATA_PROVIDER=firebase`. **No page, hook, engine or repository code should need to change.** If one does, the abstraction leaked; fix it now, not then.
