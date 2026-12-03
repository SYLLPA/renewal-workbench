# Renewal Workbench

A prototype for customer-success managers who own a portfolio of renewals and can only personally step in on a few accounts each week. All data is fictional.

> Status: the backend (rules, API, persistence, tests) is complete. The frontend (`frontend/`) is intentionally empty until the visual mockup is approved.

## Who it is for

- **Buyer:** head of customer success.
- **Primary user:** a customer-success manager with 40 accounts who can intervene in person with only **two accounts per week**.
- **Secondary user (simulated):** an account owner who follows through on plans. Shown in the same app, always labeled as a simulation.

## Business outcome and workflow replaced

Outcome: the manager spends scarce in-person time on the right accounts, early enough to matter, and nothing slips through unnoticed.
Replaced workflow: renewal dates, usage and support notes in three separate spreadsheets, cross-read by hand.

The app does **not** pick accounts for the manager. It shows the portfolio on a time axis, labels each account's problems and their difficulty with the rule that produced them, and lets the manager choose.

## The important trade-off

In-person time is the scarce resource, so the app makes capacity explicit (two slots per week column) and routes work by difficulty: hard problems get a manager slot, easy ones go to the account owner, missing data becomes an owner task. The cost is that the routing is rule-based and deliberately simple: it will not capture nuance a human would, which is why every status shows its rule and signal values, and the manager's own interpretation lives in a separate, labeled "Hypothesis" field.

## Proposed success metric

**% of accounts renewing in the next 35 days that had a timely, evidence-backed intervention or information request before renewal.**

- *Timely:* a saved plan or information request exists with a follow-up date on or before the renewal date.
- *Evidence-backed:* the record is saved alongside the signals and rule citations visible at that time (the activity log keeps this).
- *How to measure:* for each snapshot, count accounts with renewal date within 35 days of the snapshot that have at least one non-cancelled plan or information request created before renewal; divide by all accounts in that window that had a non-healthy status or unknown data.
- *Limitations:* this measures process coverage, not outcomes. It is correlation, not causation: it does not show that interventions caused renewals and the app makes no churn-prevention claim. Small samples (6 demo accounts) make any percentage illustrative only.

## Deliberately left out

Authentication, live analytics, integrations, CRM sync, real outreach, any churn model or predictive score.

## Rules and assumptions

Everything below is intentional. If behavior differs from this table, it is a bug.

| Area | Rule |
|---|---|
| Sample day | Fixed at `2026-06-01`, stored with the seed. Days to renewal are computed against it, never the real clock, so every reviewer sees the same data. |
| Columns | This week (≤7d), Week 2 (8–14d), Week 3 (15–21d), Weeks 4–5 (22–35d), Later (36d+). An overdue renewal counts as "This week". |
| `technical` | Open issue: critical → hard, non-critical → easy. Resolved issues are ignored. |
| `adoption` | Adoption < 50% **or** a drop of ≥ 30 points from the previous period → easy (owner runs enablement). 49% is a problem, 50% is not. A 29-point drop is not, 30 is. |
| `commercial` | Budget/approval pending → hard. |
| `sponsor` | Sponsor unreachable → hard. |
| `missing-data` | Adoption or sponsor sentiment unknown → "needs info" (neither easy nor hard). **Unknown adoption is never treated as 0**: it is not rendered, stored, sorted or scored as zero. Setting adoption to unknown requires a reason. |
| Several problems | An account can have several; all are shown. |
| Overall status | hard if any hard; else needs-info if any missing data; else easy if any easy; else healthy. |
| Routing | Hard → manager in-person slot. Easy → account owner executes, manager tracks (no slot). Missing data → "More information needed" task assigned to the account owner (owner and due date required); no slot, no invented intervention. |
| In-person slots | 2 per column, none in "Later". **A slot belongs to the week in which the in-person meeting happens (the plan's follow-up date, counted in days from the sample day), not the week of the renewal.** Reason: with the seed, no renewal week holds three hard accounts, so a per-renewal-week limit could never be reached; capacity is a calendar constraint on the manager. A done plan keeps its slot used; cancelling frees it. One active in-person plan per account. Assigning a third slot in a week returns a 409 naming the accounts that hold the slots. |
| Intervention matching | adoption → Enablement/training session; technical → Escalate to support/engineering; commercial → Commercial conversation with sponsor/economic buyer; sponsor → Find new sponsor / executive outreach; missing-data → Fix reporting / collect data. Choosing another is allowed and saved with a warning ("does not match identified problem"). |
| Follow-up date | Required, a real date, not before the sample day, not after the renewal date (renewal day itself is allowed). |
| Easy problem + in-person | Rejected: easy work does not spend a manager slot. A hard problem may be saved as owner follow-through, with a warning. |
| Status recompute | Updating a signal recomputes status server-side and returns a change notice, e.g. "Cove: Hard → Healthy because the critical issue was resolved." An open information request closes itself when the missing data is present; open plans whose problem has disappeared are flagged for review, not silently closed. |
| Hypothesis | Free text, kept apart from observed signals and from the agreed plan. |
| Not a prediction | Statuses are rule outputs on observed data. There is no score and no claim of preventing churn. |

## Local setup

Requires Node 22+.

```bash
cd backend
npm install
npm run start:dev      # API on http://localhost:4000, in-memory MongoDB when MONGODB_URI is empty
```

- `MONGODB_URI` empty and `NODE_ENV` not `production`: the API starts an in-memory MongoDB (`mongodb-memory-server`, a dev dependency; the first run downloads a MongoDB binary). Data is lost on restart. **Production requires a real `MONGODB_URI`** and refuses to start without it.
- Copy `backend/.env.example` to `backend/.env` to set `MONGODB_URI`, `FRONTEND_ORIGIN` (CORS) and `PORT`.
- The seed loads automatically when the collection is empty. `POST /reset` restores it.

Tests (run one at a time):

```bash
cd backend
npm test            # unit tests for the pure rules
npm run test:e2e    # API tests against an in-memory MongoDB
```

## API

`GET /health`, `GET /meta`, `GET /portfolio`, `GET /accounts`, `GET /accounts/:id`, `POST /accounts/:id/plans`, `POST /accounts/:id/info-requests`, `PATCH /accounts/:id/plans/:planId`, `PATCH /accounts/:id/hypothesis`, `PATCH /accounts/:id/signals`, `POST /reset`.
Validation errors are `400 { message, errors: { field: message } }`; slot conflicts are `409 { code, message }`.

## Key engineering choices

- Business rules are a pure module (`backend/src/accounts/rules.ts`): no framework, no I/O, no clock. The API returns derived status and reasons, so any client has one source of truth.
- Writes are serialised in-process so the slot limit cannot be raced. This is correct for the single instance this prototype runs on; a multi-instance deployment would need a database-level guard.
- Separate services deploy separately (`render.yaml`, one `rootDir` per service). Secrets use `sync: false`.

## How AI was used

TODO (JL): write this section in your own words.

## What was tested

- 33 unit tests on the rules: week boundaries (7/8, 14/15, 21/22, 35/36), adoption null versus 0, adoption 49/50, drop 29/30, multiple problems, overall status, and the expected status of each of the six seeded accounts.
- 18 end-to-end tests (supertest + in-memory MongoDB): listing, portfolio, valid plan, incomplete plan, follow-up date validation, third-slot rejection and release on cancel, easy-problem routing, mismatch warning, information request ownership, owner completion with outcome note, signal updates with change notices, unknown adoption handling, hypothesis, 404s, reset.
- Manual smoke: production build started and queried over HTTP.

## What remains untested

- The frontend (not built yet).
- Behavior against a real MongoDB Atlas cluster (tests use an in-memory server).
- Concurrent writers from several instances.

## Known limitations

- Free hosting cold starts: the first request after idle can take tens of seconds.
- No authentication: the "manager" and "owner" roles are labels, not permissions.
- Dates are calendar days; no time zones.

## Next steps

Frontend (timeline, account detail, owner simulation) after mockup approval; Render deploy of both services; the reviewer walkthrough and manual checklist below become click-through once the UI exists.

## Reviewer walkthrough (API level until the UI exists)

1. `GET /portfolio`: Cove is hard (critical open issue, Week 3); Drift is needs-info with adoption `null` and a reason, not 0%.
2. `POST /accounts/cove/plans` with the technical intervention, `deliveryMode: "in-person"`, a follow-up date between 2026-06-16 and 2026-06-22: saved, slot shown in the Week 3 column.
3. `POST /accounts/drift/info-requests` with owner Tom Okafor and a due date: a task for the owner, no slot used.
4. `GET /accounts/cove`: the plan persists (it is stored in MongoDB, not in memory of the request).
5. `PATCH /accounts/cove/signals` with `{"resolveIssueIds":["cove-issue-1"]}`: the response notice reads "Cove: Hard → Healthy because the critical issue was resolved."

## Manual checklist

- [ ] Seed shows Atlas healthy, Beacon hard, Cove hard, Drift needs-info, Ember hard, Field healthy.
- [ ] Drift never shows 0% adoption.
- [ ] Empty plan is rejected with field messages and nothing saved.
- [ ] Follow-up date in the past or after renewal is rejected with an explanation.
- [ ] A third in-person plan in one week is rejected naming the accounts holding the slots.
- [ ] Easy problem cannot take an in-person slot.
- [ ] A mismatched intervention saves with a warning.
- [ ] Resolving Cove's issue produces the change notice and a log entry.
- [ ] Plans persist after restarting against a real `MONGODB_URI`.
- [ ] `POST /reset` restores the seed.
