# Complaint Anomaly Detection

An early-warning feature for administrators (issue #823). It finds days when a ward received unusually many complaints in one category, stores an alert, and lets administrators review it in **Civic Intelligence Center → Complaint Anomalies**.

It is an explainable statistical method, not a trained AI or machine-learning model. It shows *that* complaints rose, not *why*.

## The problem

A burst water main can appear first as twelve leak reports from one ward. Spotting that by hand means knowing what is normal for every ward and category. A fixed limit such as "more than 10 a day" doesn't work either: that could be routine in a busy ward and alarming in a quiet one. This feature compares each ward and category with its own recent history.

It is separate from two similar features: hotspot forecasting groups complaints by *location*, and root-cause analysis links *related* complaints. This one looks at *frequency over time*.

## Architecture

```mermaid
flowchart LR
    Panel["AnomalyDetectionPanel.jsx"] -->|ID token| API["/api/v1/anomalies<br/>routes/anomalies.ts"]
    API --> Service["service.ts"]
    Service --> Source["complaintSource.ts<br/>bounded read"]
    Source --> Issues[("issues")]
    Source --> Agg["aggregation.ts<br/>daily counts"]
    Agg --> Engine["engine.ts<br/>MAD and severity"]
    Engine --> Store["alertStore.ts<br/>transactions"]
    Store --> Alerts[("anomalyAlerts")]
```

Backend files are in `functions/src/anomaly/`. `engine.ts`, `aggregation.ts` and `calendar.ts` do no I/O, so they can be tested without Firebase.

What happens when an administrator selects **Run Detection**:

1. The API checks the administrator's token and the request.
2. Complaints from the history window are read, newest first, in pages.
3. They are counted per ward, category and day.
4. Each target day is compared with the days before it.
5. Anomalies are saved. Existing alerts are updated, never duplicated.

## Statistical method

For one ward and category, let *X* be the daily counts in the history window:

```
median = median(X)
MAD    = median(|x - median|)        for every x in X
score  = 0.6745 × (count - median) / MAD
```

The score is the **modified Z-score**. The factor 0.6745 makes it comparable to an ordinary Z-score for normally distributed data.

**Why MAD and not standard deviation?** One extreme day inflates a standard deviation, which can hide the next spike. The median and MAD barely move: `1, 2, 3, 4, 5` and `1, 2, 3, 4, 500` both have a MAD of 1.

**Example.** With a history of 2, 3, 2, 3 and then 12 complaints, the median is 2.5 and the MAD is 0.5, so the score is 0.6745 × 9.5 / 0.5 = 12.8. (By default, four days is too little history to judge.)

### When MAD is 0

If more than half of the days have the same count, the MAD is 0 and the score is undefined. This is common in quiet wards. The engine then uses the increase over the median alone, with higher limits. The score is stored as `null`, `method` is `zero_mad_fallback`, and the explanation says so.

### Severity

An alert needs at least **5 complaints** that day and a count above the median. It gets the highest severity whose limits are all met:

| Severity | Score | Increase over median | Increase when MAD is 0 |
|---|---|---|---|
| LOW | ≥ 3.5 | ≥ 3 | ≥ 5 |
| MEDIUM | ≥ 5 | ≥ 5 | ≥ 8 |
| HIGH | ≥ 8 | ≥ 8 | ≥ 12 |

Requiring an increase as well as a score prevents alerts for changes such as 1 to 3 complaints, which can score highly but mean little.

These are starting values that have not been tuned on real municipal data. They live in `config.ts`. Increase `ALGORITHM_VERSION` when a change could alter results.

### History requirements

- The window is the **28 days** before the target day. The target day is never part of its own baseline.
- At least **14 observed days** are needed; otherwise the result is `insufficient_history` and no alert is raised.
- Days follow **Asia/Kolkata** time. Today is never judged, because it isn't over.

A day without complaints counts as zero only if it was read in full and falls after the first complaint ever recorded. Other days are *unknown* and left out, because treating them as zero would lower the baseline and cause false alerts.

### Which complaints count

- The date is `createdAt`. The ward is `wardId`, or `ward` on older records. Complaints without a ward are skipped and reported, never assigned one.
- Categories are matched ignoring case and extra spaces. Unrecognised categories keep their own baseline and are not merged into "Other".
- Rejected and merged complaints still count: several people reporting one leak is the signal we want.

## API

All endpoints are under `/api/v1/anomalies` and require an `Authorization: Bearer <Firebase ID token>` header from an account with the `admin` (or `super_admin`) claim. Responses use the standard `{ success, data }` or `{ success, error: { code, message } }` format.

| Endpoint | Input | Returns |
|---|---|---|
| `GET /` | `status` (optional), `limit` 1–100, default 50 | `alerts`, `activeCounts` |
| `POST /detect` | `{ "evaluationDays": 1–7 }`, default 1 | Coverage, skipped complaints, outcomes, alerts created and updated |
| `PATCH /:id/status` | `{ "status": "acknowledged" \| "resolved" \| "dismissed" }` | `alert` |

| Status | Code | Meaning |
|---|---|---|
| 400 | `invalid_request` | Invalid or unknown input |
| 401 | `unauthenticated` and other token codes | Missing, invalid or expired token |
| 403 | `permission_denied` | Not an administrator |
| 404 | `anomaly_not_found` | No such alert |
| 409 | `invalid_status_transition` | Status change not allowed |
| 429 | `rate_limit_exceeded` | More than 5 detection runs in a minute |
| 500 | `internal_error` | Unexpected failure; details are only logged |

Status changes: `new` → any review status; `acknowledged` → `resolved` or `dismissed`; `resolved` or `dismissed` → `acknowledged` (reopen).

## Stored alerts

Collection: `anomalyAlerts/{alertId}`

| Fields | Content |
|---|---|
| `wardId`, `wardName`, `category`, `targetDate`, `timeZone` | What the alert is about |
| `observedCount`, `increase`, `score`, `severity`, `method`, `explanation` | The finding |
| `baseline` | `median`, `mean`, `mad`, `sampleSize`, `windowStart`, `windowEnd` |
| `algorithmVersion`, `excludedObservations` | How it was calculated |
| `status`, `reviewedBy`, `reviewedAt` | The latest administrator decision |
| `firstDetectedAt`, `lastDetectedAt` | When detection found it |

**Deduplication.** The document ID is a hash of ward, category and day, so every run addresses the same document. Reading and writing happen in one transaction, so simultaneous runs cannot create two alerts. A repeat run updates the finding but never writes `status`, `reviewedBy`, `reviewedAt` or `firstDetectedAt`.

**Indexes.** The `anomalyAlerts` collection uses two composite indexes in `firestore.indexes.json`:

- `status` + `targetDate` (descending): supports filtered alert listing.
- `status` + `severity`: supports active alert counts by severity.

The complaint queries filter by `createdAt`, which uses Firestore's automatic single-field index.

## Security

- The API uses the existing `requireAuth(['admin'])` middleware. The reviewer's identity comes from the verified token, never from the request.
- Firestore rules let administrators read alerts and block **all** client writes, including those by administrators. Otherwise the status rules could be bypassed from a browser.
- Firestore rules also accept a role stored in `users/{uid}` for accounts without a role claim. The API does not, so such administrators see the page but get a `403`. Run `node scripts/set-admin-claim.js <email> admin`, then have them sign in again.
- Detection reads only date, category and ward fields, not descriptions, addresses or reporter IDs.
- The build adds this project's exact API origin to the Content Security Policy.

## Setup

**Deployment**

1. Set `CORS_ALLOWED_ORIGINS` for the functions to the site's origin (comma-separated for several). Without it, browsers cannot use the API.
2. Deploy the functions, Firestore rules and indexes.
3. If the API is not the `api` function in `us-central1`, set `VITE_API_BASE_URL` when building the site.
4. Ensure administrator accounts have the Firebase Auth `admin` custom claim. A role stored only in Firestore is insufficient for API access. After setting the claim, users must sign in again to refresh their ID token.

**Local emulators**

1. Create `functions/.env.local` containing `CORS_ALLOWED_ORIGINS=http://localhost:5173`.
2. Set `VITE_USE_EMULATORS=true` and use a `demo-` project ID in `.env`, as shown in `.env.example`.
3. Run `npm --prefix functions ci`, then `npm run functions:build`.
4. Start and seed the emulators as described in [CONTRIBUTING.md](../CONTRIBUTING.md).

The seed data has no ward IDs and too little history, so detection correctly raises no alerts with it.

## Running the tests

```bash
npm run functions:test
```

```bash
npx vitest run src/config/api.test.js src/firebase/anomalyDetection.test.js src/components/admin/AnomalyDetectionPanel.test.jsx src/pages/admin/AdminIntelligenceCenterPage.test.jsx
```

The rules tests in `tests/rules/anomalyAlerts.rules.test.js` need Java 21 for the emulators:

```bash
npm run test:security
```

Backend tests use in-memory stand-ins for Firestore, not a real database.

## Interpreting an alert

1. **Compare the count with the median.** "15 against a usual 3" says more than the score alone.
2. **Use the score to judge how unusual it is for that ward.** "Not available" means the history barely varied, so only the increase was used.
3. **Open the complaints for that ward and day.** Check whether they describe one incident, several, or repeated reports by one person.
4. **Record a decision.** *Acknowledge* if someone is looking into it, *Resolve* once it is handled, and *Dismiss* if it needs no action.

No alert does not mean no problem. Read the run summary: it says how many checks lacked enough history and how many complaints were ignored.

## Known limitations

- **Manual runs.** Nothing is detected until an administrator runs it. One run can look back 7 days.
- **Daily resolution.** A spike is flagged after the day ends, not while it happens.
- **No weekday or seasonal pattern.** If Mondays are always busier, a normal Monday can be flagged. So can predictable events such as monsoon rain.
- **Slow increases** become part of the baseline and may never be flagged.
- **Read cost.** Each run reads every complaint in the window, up to 10,000. Beyond that the oldest days are dropped and the run is marked `truncated`.
- **Current data only.** Moving a complaint to another ward or category changes later calculations, and an alert that no longer applies stays until it is dismissed.
- **Invalid dates.** Complaints whose `createdAt` is missing or not a Timestamp are never returned by the query, so they cannot be reported as skipped.
- **Only the latest review is stored**, not a history of decisions.
- **The detection rate limit is per server instance**, so it is not a strict overall cap.

## Why statistics first, and what could follow

A trained model needs a large labelled history of real incidents, which this project does not have. This method works with two weeks of data, costs little to run, and every alert can be checked by hand. The reviews it collects could later become that labelled data.

Possible next steps, roughly in order of value:

1. Tune the thresholds using dismissed and resolved alerts.
2. Run detection on a daily schedule. The project already has one scheduled function; this would add recurring read costs.
3. Store daily totals so runs no longer re-read complaints.
4. Compare like weekdays once several months of history exist.
5. Evaluate forecasting or trained models against this method as the baseline.
