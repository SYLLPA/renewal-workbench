# Renewal Workbench

A prototype for customer-success managers who own a portfolio of renewals and can only step in personally on a few accounts each week. All data is fictional.

- Live app (UI and API on one URL): https://renewal-workbench.onrender.com
- Repository: https://github.com/SYLLPA/renewal-workbench

## Who it is for

- **Buyer:** head of customer success.
- **Primary user:** a customer-success (CS) manager with 40 accounts who can visit in person only **two accounts per week**.
- **Secondary user (simulated):** the account owner, who follows through. The app has no login: a "View as" switch stands in for a second user and an amber DEMO bar says so whenever the owner view is active.

## Business outcome and workflow replaced

Outcome: scarce in-person time goes to the accounts where it can still change the renewal, early enough to matter, and nothing slips through unnoticed.
Replaced: renewal dates, usage and support notes in three separate spreadsheets, cross-read by hand every week.

## How it helps decide (and why it does not pick for you)

The app **suggests by urgency x problem difficulty and the manager approves**. It never ranks by contract size: Atlas is the biggest account ($100k) and healthy, so it gets nothing. Each hard account (budget not approved, sponsor unreachable, critical issue) gets a suggested CS visit in its renewal week, or the nearest earlier week with a free slot. Easy problems (low or falling adoption, a minor issue) go to the account owner. Missing data becomes a task for the owner to obtain it. **Nothing is approved automatically.**

Why the two-lane weekly plan exists: in-person visits are where commitments are made, so the plan makes capacity visible (two CS visits per week) and shows what the owner does around each visit. That is also why **Tasks** and **Meetings** exist: agreements made in a visit become tasks, so commitments do not live only in someone's head.

## The important trade-off

Routing is rule-based and deliberately simple. It will miss nuance a human sees, so every status shows the exact rule and signal value that produced it, and the manager's own interpretation lives in a separate box labelled **Likely cause · hypothesis**, tagged "Not confirmed". Three things are kept apart on purpose:

| Part | What it is |
|---|---|
| **Signals** (Evidence) | Observed data. Unknown values are shown as Unknown with the reason, never as 0. |
| **Likely cause · hypothesis** | The manager's interpretation of why it is happening. Never shown as a fact. |
| **Plan** | What was agreed to do: intervention, owner, follow-up date, optional commitment. |

## Proposed success metric

**% of accounts renewing in the next 35 days that had a timely, evidence-backed intervention or information request before renewal.**

- *Timely:* a saved plan, an approved visit or an information task exists with a date on or before the renewal date.
- *Evidence-backed:* the record sits next to the signals and rule citations visible when it was made (the activity log keeps that trail).
- *How to measure:* per weekly snapshot, divide accounts renewing within 35 days that have at least one such record created before renewal by all accounts in that window with a non-healthy status or unknown data.
- *Limitations:* it measures process coverage, not outcomes. It is correlation, not causation: it does not show that interventions caused renewals, and the app makes no claim of preventing churn. With seven demo accounts any percentage is illustrative only.

## Deliberately left out

Real authentication and permissions (roles are simulated with a header, see below), live analytics, integrations, CRM sync, real outreach, any churn model or predictive score, notifications, multi-user concurrency control.

## Roles (simulated, no auth)

Every write needs the header `X-Demo-Role: cs | owner`; the API enforces it with `403` (the UI also hides buttons that would be refused). The header is a demo stand-in, not security.

| Role | Can |
|---|---|
| Customer Success | approve CS-lane items, "Owner only", move items between weeks, mark CS visits done, save plan / "More information needed", edit hypothesis, update signals and resolve issues |
| Account owner | approve owner-lane items, accept/decline an invitation to a visit, "Needs Customer Success", mark own items done |
| Both | create tasks, log meetings, post comments, reset demo data |
| Task assignee only | tick or reopen a task (the other role gets 403) |

## Weekly plan rules

Weeks are counted from the sample day: This week, Next week, In 2 weeks, In 3 weeks. Two lanes: **Customer Success** (in person, max 2 per week, a third returns `409` naming the accounts that hold the slots) and **Account owner** (no cap).

Statuses: `suggested` -> `approved`; owner companion `joining` -> `accepted` or `declined`; `done`.

- Approving a CS visit creates an owner companion "Joins the visit" (`joining`) in the same week. The owner accepts or declines. Colour means confirmation: dashed = suggested, **amber = awaiting owner** (the invitation is unanswered), green = confirmed (approved, or accepted: "Joins visit"). The Customer Success card of the visit also says "Owner: pending / accepted / declined".
- **Owner only:** CS moves a suggested visit to the owner lane and frees the slot.
- **Needs Customer Success:** the owner escalates an item into a CS suggestion (`409` if that week already has 2 visits).
- **Move:** to another week of the same lane, never after the account's renewal week, respecting the CS cap. Moving a visit moves its companion. Cards move by drag and drop or by focusing them and pressing the left/right arrow keys.
- A suggestion disappears when it no longer applies (account healthy, or its problem changed: an easy-state task is dropped when the account turns hard); an approved one stays. A finished (`done`) visit, or a visit handed to the owner, counts as an existing visit, so no second suggestion appears. Missing data always gets its owner "Get usage data" task, even on a hard account. Reopening an issue brings a suggestion back.

## Rules and assumptions

Everything below is intentional. If behaviour differs from this table, it is a bug.

| Area | Rule |
|---|---|
| Sample day | Fixed at `2026-12-03`, stored with the seed. Days to renewal use it, never the real clock, so every reviewer sees the same data. Header shows "Data as of Dec 3, 2026". |
| Seed | The six accounts from the brief, plus **Grove** (an added record: $30,000, 26 days, adoption 42%, sponsor positive). None of the six originals has only an easy problem, so Grove shows the owner-only case. Owners: Ember, Cove, Drift, Atlas = Maya Chen; Beacon, Grove, Field = Leo Park. Cove also has a seeded hypothesis and a past meeting so the tabs are not empty. |
| Renewal columns | Renews this week (<=7d), Next week (8-14d), In 2 weeks (15-21d), In 3-5 weeks (22-35d), Later (36d+). Overdue counts as this week. Planning weeks use the same boundaries; anything past day 21 is "In 3 weeks". |
| `technical` | Open issue: critical -> hard, non-critical -> easy. Resolved issues are ignored. |
| `adoption` | Adoption < 50% **or** a drop of >= 30 points -> easy (owner runs enablement). 49% is a problem, 50% is not; a 29-point drop is not, 30 is. |
| `commercial` | Budget/approval pending -> hard. |
| `sponsor` | Sponsor unreachable -> hard. |
| `missing-data` | Adoption or sponsor sentiment unknown -> "needs info". **Unknown adoption is never treated as 0**: not rendered, stored, sorted or scored as zero. Setting it unknown requires a reason. |
| Several problems | All are shown (Ember: budget + adoption). Overall status: hard if any hard; else needs-info if any missing data; else easy if any easy; else healthy. |
| Conflicting signals | Never averaged or hidden. Cove has strong adoption (80%) and a positive sponsor **and** a critical issue: it is Hard, and the good signals stay visible as green tiles next to the red one. Ember's sponsor is reachable but budget is pending: both shown. A valuable account (Atlas) is not treated as at risk, and an unhappy signal does not get the same intervention as an adoption problem: each problem type maps to its own intervention and owner. |
| Who acts | Hard -> Customer Success. Easy -> account owner. Missing data -> a task for the account owner to get it; no slot, no invented intervention. |
| Suggestions | Hard -> CS suggestion in the renewal week (or the latest earlier week with a free slot). Easy-only -> owner suggestion in the renewal week (capped at In 3 weeks). Missing data -> owner "Get usage data" this week. Healthy -> nothing. |
| Slot week | A CS slot belongs to the week the visit happens. |
| Plan | Intervention (the one matching the problem is suggested; another is saved with a visible "does not match identified problem" warning), owner (required), follow-up date (required, not before the sample day, not after the renewal date; the renewal day itself is allowed), commitment (optional). One current plan per account; each save is logged. |
| More information needed | Alternative to a plan: owner (must be the account owner) and due date required. Creates an owner task and closes itself when the data is entered. |
| Tasks | Title, assignee (CS or owner), due date (same date rule as the plan). |
| Meetings | Date (not after renewal), notes required, attendees and agreements optional. "Create a task for each agreement" makes one task per agreement for whoever logged it, due on the meeting date (or the sample day if the meeting was earlier). |
| Status change notice | Updating a signal recomputes status on the server and returns and logs a notice such as "Cove: Hard -> Healthy because the critical issue was resolved." |
| Not a prediction | Statuses are rule outputs on observed data. No score, no claim of preventing churn. |
| Simulated users | "Account owner" is labelled as a simulation everywhere it acts. Names are fictional. |

## Architecture

**One service.** The Next.js frontend is built as a static export (`frontend/out`, plain HTML, JS and CSS) and the NestJS server serves it and the API from the same origin:

```
browser --- GET /            -> NestJS serves frontend/out/index.html (static files)
        --- /api/*           -> NestJS controllers -> MongoDB
```

Why: one deploy, one cold start, one URL, and no CORS in production (the app calls `/api` on its own origin). The frontend only does client-side fetches, so a static export loses nothing. The cost is that the two halves ship together: a frontend change redeploys the API. Everything under `/api` is JSON, including 404s.

Routes: `GET /api/health`, `/api/portfolio`, `/api/accounts`, `/api/accounts/:id`; `POST /api/items/:id/{approve,owner-only,needs-cs,accept,decline,done}`, `PATCH /api/items/:id/move`; `POST /api/accounts/:id/{plan,info-request,tasks,meetings,comments}`, `PATCH /api/accounts/:id/{hypothesis,signals,tasks/:taskId}`; `POST /api/reset`. Writes need the `X-Demo-Role` header. Validation errors are `400 { message, errors: { field: message } }`, conflicts `409 { code, message }`, wrong role `403`.

## Local setup

Requires Node 22+.

**Production-like, one command (one server on http://localhost:4000):**

```bash
npm run build     # frontend: npm ci + static export; backend: npm ci + build
npm start         # node backend/dist/main.js  (in-memory MongoDB when MONGODB_URI is empty)
```

**Split development (hot reload for both):**

```bash
cd backend  && npm install && npm run start:dev   # API on http://localhost:4000/api
cd frontend && npm install && npm run dev         # UI on http://localhost:3000, calls the API above
```

- In split mode the API enables CORS for `http://localhost:3000` by default outside production (override with `FRONTEND_ORIGIN`), and `frontend/.env.development` points `next dev` at `http://localhost:4000/api` through `NEXT_PUBLIC_API_URL`.
- In production the frontend calls `/api` on its own origin: leave `NEXT_PUBLIC_API_URL` and `FRONTEND_ORIGIN` unset.
- The static folder is resolved relative to the backend (`frontend/out`); set `STATIC_DIR` to use another folder. If it does not exist the server logs a warning and serves the API only.
- With `MONGODB_URI` empty and `NODE_ENV` not `production`, the API starts an in-memory MongoDB (`mongodb-memory-server`, a dev dependency; the first run downloads a MongoDB binary). Data is lost when it stops. **Production requires a real `MONGODB_URI`** (include the database name) and the API refuses to start without it.
- The seed loads automatically when the database is empty. "Reset demo data" in the header (both roles, with a confirm dialog) restores the whole initial state: accounts and signals, suggestions (nothing approved), plans, hypotheses, tasks, meetings, comments and activity.
- Request bodies are limited to 100 kb.

Tests (run one suite at a time):

```bash
cd backend  && npm test              # unit tests for the pure rules
cd backend  && npm run test:e2e      # API tests against an in-memory MongoDB, plus static serving
cd frontend && npm run lint
npm run build                        # from the repo root, then:
cd e2e      && npm install && npx playwright test    # real browser against the single built server
```

Browser tests start the built server on :4000. If Playwright's own Chromium is not installed, set `CHROMIUM_PATH` to a local Chrome/Chromium executable.

## Deploy (Render)

`render.yaml` declares **one** web service on the `starter` plan (a starter instance does not sleep, so there is no cold start). The live demo may run on the free plan, where the first request after idle takes up to ~50 seconds. Settings, if you create it by hand:

| Setting | Value |
|---|---|
| Build command | `cd frontend && npm ci --include=dev && npm run build && cd ../backend && npm ci --include=dev && npm run build` |
| Start command | `node backend/dist/main.js` |
| Health check path | `/api/health` |
| Environment | `NODE_ENV=production`, `NODE_VERSION=22`, `MONGODB_URI` (secret) |

Steps: create a MongoDB Atlas cluster, set `MONGODB_URI` to its connection string **including the database name** (for example `mongodb+srv://user:pass@cluster.example.mongodb.net/renewal-workbench`), deploy. That is all: there is no second service, no CORS setting and no URL to wire between services. `--include=dev` is needed because `NODE_ENV=production` would otherwise skip the TypeScript toolchain during the build.

Atlas: under Network Access, allow the hosting provider's outbound addresses. Those addresses change, so a prototype usually allows `0.0.0.0/0` and relies on a strong database password; do not do that for real data.

### Shared demo state

The deployed demo uses **one shared database**. Every reviewer sees and edits the same data, and **Reset demo data restores the seed for everyone**. Reset runs inside the API's write lock and reads wait for it, so nobody sees an empty or half-built portfolio while it runs, but changes made by someone else at that moment are lost.

## Performance

The hosted demo is only as fast as its database is close. **Put the MongoDB cluster in the same region as the Render service** (a cross-ocean hop costs ~170 ms per Mongo operation, paid again for every operation done in sequence).

The API was reshaped so an action costs few, parallel operations. Measured as Mongo operations per request (mongoose debug, test `backend/test/roundtrips.e2e-spec.ts`, which fails if a budget is exceeded):

| Action | Before | After | Sequential steps now |
|---|---|---|---|
| Portfolio read | 3 | 2 | 1 |
| Approve | 9 | 4 | 2 |
| Accept / decline | 8 | 4 | 2 |
| Owner only | 8 | 4 | 2 |
| Needs Customer Success | 9 | 4 | 2 |
| Move | 11 | 4 | 2 |
| Save plan | 5 | 3 | 2 |
| Toggle task | 5 | 3 | 2 |
| Reset | 23 | 6 | 2 |

How: a write loads accounts and plan items in one parallel read, changes them in memory (suggestions are recomputed only for the affected account), writes back with `bulkWrite`, and answers with the new portfolio computed from the same memory, so the browser never refetches. The seed is built in memory and written with `insertMany`. The sample day is cached. The UI applies the answer directly and updates cards optimistically (rolling back with an error message on failure), so a click feels instant even when the database is far.

## Key engineering choices

- Business rules are a pure module (`backend/src/accounts/rules.ts`): no framework, no I/O, no clock. The API returns derived status, reasons and the action line per problem, so the UI never re-derives anything.
- Writes are serialised in-process so the weekly cap cannot be raced. Correct for the single instance this prototype runs on; several instances would need a database-level guard.
- Validation errors are `400 { message, errors: { field: message } }` and the UI shows them next to the field. Conflicts are `409 { code, message }`; wrong role is `403`.
- Accessibility: semantic HTML, labelled controls, visible focus, dialogs trap focus and close on Esc, an `aria-live` region announces every action and error, nothing depends on drag alone, and colour is never the only signal (every status has text).

## How AI was used

I used Claude Code (Anthropic) as the main tool: one coordinating agent, implementation agents that wrote the code, and an independent reviewer agent that never saw the others' reasoning. AI wrote most of the code, the tests and the deploy scripts. **The product decisions, the bug hunting by hand and the screen language were mine.**

**What I decided**
- The app shows, it never decides. Everything starts as a suggestion and turns green only when a person approves it.
- Time is the primary axis: a weekly agenda with a hard cap of 2 in-person Customer Success visits per week.
- The second axis is how hard the problem is. Hard problems (budget, unreachable sponsor, critical issue) get an in-person visit, where a commitment can be negotiated, even one that lands after renewal. Easy ones go to the account owner with Customer Success following up. Missing data is the owner's task.
- Two roles, each approving its own lane. An approved visit stays amber until the owner accepts it.
- Evidence, hypothesis and plan are kept apart, visually too.
- One server for UI and API (the AI had first deployed two), and the database in the same region as the server.

**Bugs I found by using it** (none of them had been caught by the automated tests)
- After a demo reset, moving a card a second time failed with "Plan item not found". It now refreshes quietly and says so in plain words.
- Approve, accept and decline took almost 2 seconds. The cause was the database sitting in São Paulo while the server ran in Oregon. After moving it, approve dropped from 1.8 s to 0.28 s, and then the AI cut database calls per click from 8–11 to 3–4.
- An approved visit showed as green before the owner had accepted it. Now it stays amber until the owner accepts.
- The owner had no way to approve their own lane, and a visit handed down to the owner could not be escalated back to Customer Success.
- In the owner's view, the useful content sat at the bottom of the account panel.
- The account panel had no way to save a comment, create a task, cancel it, or mark it done.

**Screen text and visual hierarchy**
- "What isn't understood doesn't work": I removed a "1 of 2" counter and labels that did not say anything.
- An "In person" card did not say why, or who was going. Every card now shows the problem, the action and who owns it.
- The account record became a CRM-style panel with tabs: overview, tasks, meetings and activity.
- The overview read as loose text with no hierarchy. I reordered it: the problem and its action first, then evidence, hypothesis and plan. Red means a problem, green means fine and amber means pending, always with text and never colour alone.
- When I asked "what is a hypothesis?", we renamed it "Likely cause · hypothesis". If the author has to ask, so will the user.
- I rejected the first design as overloaded. We went through 6 mockups before any code.

**How I checked it**
- I used every version myself on the deployed app.
- The business rules live in a pure module that I reviewed by hand against the brief. 43 unit tests cover them, with the edge cases: unknown adoption vs 0, 49/50%, a 29/30-point drop.
- 56 API tests, including a per-endpoint budget on database round trips, and 10 browser tests, also run against the deployed app.
- Before every push an independent reviewer agent read the diff. It found 4 race conditions when two clicks overlap, fixed before release.
- Running the browser tests against the live app caught a bug that did not show up locally: the "board refreshed" message appeared before the board had actually refreshed. Fixed.

**What I did not delegate:** what counts as "hard", how many visits fit in a week, what each role may do, what the screen says, and when something is done.

## What was tested

- 43 unit test cases (one suite file) on the rules: week boundaries (7/8, 14/15, 21/22, 35/36), adoption null vs 0, adoption 49/50, drop 29/30, multiple problems, overall status, planning weeks, action text, and the expected status of all seven seeded accounts.
- 46 API end-to-end test cases (supertest + in-memory MongoDB; every route under `/api`): seed and suggestions, Grove as owner-only, role 403s, approve with companion creation, accept and decline, owner-only, CS cap 409, move after renewal rejected, needs-CS escalation and its cap, task toggle by the wrong role, plan validation and mismatch warning, "More information needed", meetings creating tasks, comments, status-change notices, unknown adoption, reset, a test that mutates many things and checks that reset returns the exact seed state, suggestion hygiene (missing data on a hard account, easy to hard and back, a handed-over visit, a done visit), reads during a concurrent reset, ids that never change when a card moves, every write answering with exactly the portfolio the next read returns (reset included), a stale item id giving a 404/409 with a stable code, free-text bounds, the CORS configuration, and static serving (`/` returns the frontend, `/api/*` stays JSON including 404s).
- 10 Mongo round-trip test cases (one per endpoint, with a budget each; see Performance).
- 10 browser test cases (Playwright), run both locally and against the deployed app: the overview hierarchy (rules collapsed, "2 of 5 rules failed", adoption drop shown), amber "awaiting owner" then green "joins visit", reset then two keyboard moves with no error, a plan changed by someone else (friendly message, board refreshed), the owner modal opening on Tasks with the weekly-plan items, board and unknown adoption, open Cove, save a plan, reload and see it persist, resolve the issue and see the notice, approve and accept a visit, keyboard move and the cap message, filter empty state, reset with its confirm dialog, meeting to tasks and the assignee-only checkbox.
- Frontend `npm run lint` and the static export build are clean, and both packages install from their lock files with `npm ci` on Node 22.

## What remains untested

- The automated API tests use an in-memory MongoDB; the real Atlas cluster and the Render deployment are covered only by the browser tests run against the live app and by manual use.
- Screen readers (the markup follows the patterns, but nobody drove it with one), and browsers other than Chromium.
- Concurrent writers from several instances.
- Drag and drop in the browser is implemented but only the keyboard path is covered by the automated tests.

## Known limitations

- On a free hosting plan the first request after idle can take about 50 seconds (the starter plan in `render.yaml` does not sleep).
- No authentication: roles are labels, not permissions.
- Dates are calendar days with no time zones; "Data as of" is fixed, so the demo does not age.
- A suggestion is created for newly raised problems only when a signal is updated, not on a schedule.

## Next steps

Real authentication and per-user ownership, a scheduled job to refresh suggestions, calendar integration for visits, and measuring the success metric above on real renewals.

## Reviewer walkthrough

Feel free to change anything: **Reset demo data** in the header restores the initial state.

1. Read the board. **Cove** (hard, critical issue) and **Drift** (needs info, "Usage unknown (report failed), not 0%") show the difference between a known problem and missing evidence. Atlas, the biggest account, is healthy and gets nothing.
2. In the weekly plan, **Approve** Cove's suggested visit (In 2 weeks). The owner companion "Joins the visit" appears in the owner lane.
3. Open Cove. Under Overview, read Evidence and "Why Hard", then try to save the plan with an empty or late date to see the field messages. Save it with a date up to Dec 24.
4. Open Drift and choose **More information needed instead**: it becomes a task for the owner, no slot used.
5. Log a meeting on Cove with two agreements and "Create a task for each agreement"; see them in Tasks and Activity.
6. Reload the page: everything is still there (stored in MongoDB).
7. On Cove, click **Resolve critical issue**: the notice reads "Cove: Hard -> Healthy because the critical issue was resolved" and the Activity tab logs it.
8. Switch **View as: Account owner**. Accept or decline the invitation; use "Needs Customer Success" on Grove; try to tick a task assigned to Customer Success (disabled).
9. Move Beacon to This week with the keyboard (focus its card, press left arrow), then try Cove: a third visit in a week is refused with a clear message.
10. Click **Reset demo data**, confirm, and see "Demo data restored."

## Manual checklist

- [ ] Header shows "Data as of Dec 3, 2026"; seed statuses: Atlas and Field healthy, Beacon, Cove and Ember hard, Drift needs info, Grove easy.
- [ ] Ember's card shows both problems (budget and adoption).
- [ ] Drift never shows 0% adoption anywhere.
- [ ] Cove's overview shows the red critical-issue tile next to green adoption and sponsor tiles (conflicting signals stay visible).
- [ ] Ember's overview: "Why Hard" strip first, rules collapsed ("2 of 5 rules failed"), adoption "↓ 5 pts", hypothesis tagged "Not confirmed".
- [ ] Nothing is approved on first load.
- [ ] Approving a CS visit creates an amber "awaiting owner" card in the owner lane; Accept turns it green ("joins visit"); Decline strikes it through.
- [ ] A third CS visit in one week is refused; moving after the renewal week is refused.
- [ ] Owner view shows the DEMO bar and only owner buttons; CS-only actions return 403 via the API.
- [ ] Plan: empty or out-of-range follow-up date shows a field message and saves nothing; a mismatched intervention saves with a warning.
- [ ] Task checkbox is disabled for the non-assignee.
- [ ] A search with no match shows "No accounts match these filters" and Clear filters works.
- [ ] Reload keeps everything; Reset demo data (cancel, then confirm) restores the seed.
- [ ] Narrow window (mobile): board in one column, weekly plan scrolls sideways, account popup full screen.
- [ ] Keyboard only: Tab reaches cards, Enter opens the popup, Esc closes it, left/right moves a focused plan card.
