# NatureLoop — Biodiversity Gain & Species Recovery MVP

React 19 + Vite + TypeScript + Tailwind, backed by **Firebase** (Firebase Auth + Cloud Firestore, project
`natureloop-7cdba`). Every record comes from user input (forms or CSV) and is processed by **rule-based engines** that return
a score, band, confidence and plain-English reasons. There is no AI/LLM call in this MVP.

A plain-English description of every page is in [`docs/PAGE_GUIDE.md`](docs/PAGE_GUIDE.md).

## First-time Firebase setup (once, in the Firebase console)

1. **Authentication → Get started → Sign-in method → Email/Password → Enable.**
2. **Firestore Database → Create database** (choose a UK/EU location such as `europe-west2` London; start in *production mode*).
3. Deploy the security rules from this folder:
   ```bash
   npx firebase login
   npm run deploy:rules
   ```
4. Open the app and register. **The first account registered becomes the admin (NatureLoop Ecologist)**; everyone else picks
   a client role and the admin assigns staff roles and site access on **Users**.

The Firebase web config lives in `.env` (`VITE_FIREBASE_*`). These keys are public identifiers; access is controlled by
`firestore.rules`.

## Run

```bash
npm install
npm run dev            # live Firebase project — http://localhost:5173
npm test               # unit tests: engines, storage, auth, access control, repository end-to-end
npm run test:emulator  # end-to-end test of Firestore adapter + Firebase Auth + security rules on the local emulator
npm run build
```

Develop without touching the live project: `npm run emulators` in one terminal, `npm run dev:emulator` in another.

Set `VITE_AUTH_PROVIDER=local` and `VITE_DATA_PROVIDER=local` in `.env` to run fully offline in browser storage (demo mode).

## Moving data from the browser-storage version

1. Temporarily set both providers to `local` in `.env`, start the app, and **Settings → Download backup**.
2. Switch both providers back to `firebase`, sign in as the admin ecologist on an empty project, and **Settings → Restore backup**.
   Sites, surveys, reports and the audit trail are imported; accounts are not (people register again), and every imported
   site is given to the admin, who can then share it on **Users**.

## Architecture

| Layer | Where | Notes |
|---|---|---|
| Storage | `src/storage/` | `DataStore` interface. `FirestoreStore` keeps a live mirror of what the user may read (onSnapshot), commits each app change in one Firestore transaction, adds `memberUids` to site records for the rules, and keeps exact sensitive-species coordinates in a staff-only collection. `LocalStorageStore` is the offline equivalent. |
| Auth | `src/auth/` | `AuthProvider` interface. `FirebaseAuthProvider`: Firebase Auth sign-in, profile + role in `users/{uid}`, admin-only role changes, reset emails. `LocalAuthProvider` for offline demos. |
| Security rules | `firestore.rules` | Server-side copy of `src/services/accessControl.ts`: site membership, read-only LPA officers, admin bootstrap, append-only audit trail, staff-only sensitive locations. |
| Repository | `src/services/siteRepository.ts` | Every write: access check → engines → change + site version + hash-chained audit entry in one transaction. |
| Engines | `src/engines/` | Pure, deterministic, versioned: biodiversity metric, data quality, habitat suitability, regulatory pathway, instrument clause reader, obligation scheduler, habitat trajectory, data loop. |
| Reference data | `src/config/*.json` | UKHab habitats, metric multipliers, species profiles. |
| Exports | `src/services/exportService.ts`, `reportBuilder.ts` | LPA / Defra / ELM / Natural England reports, Defra-aligned XLSX, Darwin Core species CSV, GeoJSON, full-record ZIP, `.ics`. |

## Known limits

- **Metric values are unverified.** `src/config/metricMultipliers.v1.json` and `ukhabHabitats.json` carry `"verified": false`.
  Check every value against the current Defra Statutory Biodiversity Metric tool before any report is submitted.
- Species profiles (`speciesProfiles.json`) are planning heuristics; have them reviewed by species specialists.
- One save can touch at most 450 records; very large CSV imports must be split.
- Site version snapshots are stored inside each site record; the rules do not stop an ecologist rewriting them (the audit
  trail does record every change).
