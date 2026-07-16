# Spec — AI Workflow FullStack Urgent Change

> Complete this before modifying code.
>
> Draft based on code inspection on 2026-07-16. Pending human review before any customer-facing code change.

## 1. Current-State Understanding

- Customer-facing symptom:
  - Support escalation for Acme Team QBR: console shows something like **Total usage cost: $100.00**, while team prepaid wallet was debited **$40.00**, with prepaid multiplier **0.4**.
  - Support cannot tell which AI result is official/customer-safe, which amount the customer pays, or whether a failed retry double-charged.
  - Sales fears inconsistency; Finance fears undercharging; Engineering suspects duplicate billing path or dashboard labeling bug.
- Affected customer / surface:
  - Acme Team operations console (`GET /` and `GET /api/console` HTML shell).
  - Analysis job APIs under `/api/analysis`.
- Frontend surfaces involved:
  - Incomplete static HTML console in `apps/legacy-app/src/console/console.controller.ts`.
  - Placeholders only: job status "Needs contract-backed state"; cost fields "Needs source of truth" / "Needs explicit label"; reviewed result not wired.
  - Labels in the shell already hint at the intended split (**Official usage cost** vs **Payable prepaid debit**), but values are not bound to `GET /api/analysis/:jobId/console`.
- Backend endpoints involved:
  - `POST /api/analysis` — create job; returns raw `AnalysisJob` (includes internal demographics early).
  - `GET /api/analysis/:jobId` — returns raw `AnalysisJob` (not the customer console contract).
  - `GET /api/analysis/:jobId/console` — returns `AnalysisJobApiResponse` via `toConsoleAnalysisJob` (intended customer contract).
- Worker / queue path involved:
  - Create path publishes `AnalysisRequested` to message queue; worker `AnalysisProcessor` sets `PROCESSING` → third-party mock call → writes `demographics` + `COMPLETED` (or `FAILED`).
  - Worker does **not** currently write `officialUsageCostCents` / `payablePrepaidDebitCents` / `prepaidMultiplier`.
  - Create path also writes **preliminary random demographics** (`confidence: 0.3`) and schedules a 2s `delayedUpdate` that can race with the worker.
- Current release state (`ops/current-rollout-state.json`):
  - Phase 1 public canary observing: stable image A (`phase0-a17f3d2`) 99%, canary image B (`phase1-b93c1a8`) 1%.
  - `canaryHasPublicTraffic: true`.
  - Phase 1 change summary: "team prepaid usage reporting labels and dashboard aggregation" — not promoted.
- Known constraints:
  - Do not change ledger semantics unless the spec proves a ledger bug.
  - Do not update a canary that already has public traffic in place (release rule).
  - Do not leak raw prompts, provider balances, credentials, or routing weights to the customer UI.
  - Keep the change surgically small; no platform rewrite.



## 2. Source-of-Truth Map

```text
CSV upload / CreateAnalysisRequest (userId, dataUrl)
  -> POST /api/analysis
  -> analysis_jobs (MongoDB) status PENDING + optional quick demographics
  -> MQ AnalysisRequested
  -> Worker AnalysisProcessor
  -> update analysis_jobs (PROCESSING -> COMPLETED|FAILED + demographics)
  -> GET /api/analysis/:jobId/console  (customer contract projection)
  -> Console UI (job status, usage labels, reviewed result, retry)
```



### Overloaded term glossary (this incident)


| Term                                         | Meaning here                                                                                               | Must not mean                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| balance                                      | Customer prepaid wallet remaining funds (ticket context)                                                   | Provider account balance; load-balancing weight                |
| total cost / Total usage cost                | Ambiguous ticket wording; likely **official list-price usage** ($100) mislabeled                           | Payable wallet debit                                           |
| official usage cost                          | List-price / reporting usage amount in cents (`officialUsageCostCents`, default 10000 = $100.00)           | Amount deducted from prepaid wallet                            |
| payable prepaid debit / actual cost (ticket) | Amount charged to team prepaid wallet (`payablePrepaidDebitCents`, default 4000 = $40.00)                  | Official usage reporting amount                                |
| prepaid / multiplier                         | Team package factor (`prepaidMultiplier`, default 0.4); expected relation: payable ≈ official × multiplier | Provider discount; load weight                                 |
| usage                                        | Job-scoped cost fields on `AnalysisJob` / projected `UsageCostDisplay`                                     | Raw gateway event stream; load-balancer usage map in auth pool |
| account                                      | Customer / team tenant (Acme Team)                                                                         | Provider credential in `MockAuthPool`                          |
| result / official result                     | Customer-safe **reviewed** insight (`ReviewedAiResult`)                                                    | Raw third-party payload; preliminary random demographics       |
| stable                                       | Deployment stable target group / image A                                                                   | Git branch named stable                                        |
| canary                                       | Public traffic canary (1% now)                                                                             | Private shadow canary                                          |
| retry                                        | Idempotent replay of a failed/partial job using `idempotencyKey`                                           | New billable event                                             |



| Concept                 | Source of truth                                                                                                                                    | Read path                                                                                                  | Write path                                                             | Must not be confused with                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| customer wallet balance | Prepaid wallet / ledger (not implemented as a separate collection in this repo; ticket asserts debit $40)                                          | Support/finance wallet view (out of band); console must show **payable debit**, not invent a second wallet | Ledger debit only on billable success with idempotency                 | Provider balance / load-balancing weight                           |
| official usage cost     | `AnalysisJob.officialUsageCostCents` (defaults applied in `toUsageCostDisplay`)                                                                    | `GET /api/analysis/:jobId/console` → `usage.officialUsageCostCents` + label                                | Persist on job when usage is recorded; do not rewrite history casually | Payable debit                                                      |
| payable prepaid debit   | `AnalysisJob.payablePrepaidDebitCents` (defaults in mapper)                                                                                        | Console `usage.payablePrepaidDebitCents` + label                                                           | Ledger write keyed by job/idempotency                                  | Official list price                                                |
| reviewed AI result      | Console projection `reviewedResult` derived from completed job demographics **after** review rules (today: any demographics including preliminary) | `GET .../console` → `reviewedResult`                                                                       | Worker (or review step) updates demographics; console mapper filters   | Raw `ThirdPartyApiResponse`; create-time random demographics       |
| dashboard label         | Explicit strings on `UsageCostDisplay` (`officialUsageCostLabel`, `payablePrepaidDebitLabel`)                                                      | Console HTML must render those labels verbatim                                                             | Copy changes only with contract tests                                  | Raw field names on `AnalysisJob`; ticket phrase "Total usage cost" |
| API contract            | `AnalysisJobApiResponse` in `@senior-challenge/shared-types`                                                                                       | `/console` endpoint only for customer UI                                                                   | Additive fields preferred; keep raw `GET :jobId` internal              | Frontend inventing labels                                          |
| upload job status       | `AnalysisJob.status` mapped to `ConsoleAnalysisStatus`                                                                                             | `/console` → `status`                                                                                      | Worker + create path                                                   | Model result quality / confidence                                  |
| release stable          | `ops/current-rollout-state.json` → `stableImage` + weight 99                                                                                       | Ops state file                                                                                             | Release tooling only                                                   | Git branch                                                         |
| canary                  | Same file → `canaryImage` + weight 1, public traffic true                                                                                          | Ops state file                                                                                             | Must not patch in place while public                                   | Shadow canary                                                      |




## 3. Frontend User Flow And UI States

- Primary user: Support / customer ops (Acme Team QBR prep), not end-consumer redesign.
- Primary path:
  1. Open console (`/` or `/api/console`).
  2. Load latest (or selected) job via `GET /api/analysis/:jobId/console`.
  3. Read status, official usage vs payable debit, reviewed result, retry eligibility.
- Empty state: No job id / no jobs — explain how to create via `POST /api/analysis`; no fabricated $100/$40.
- Loading state: Status region announces loading; cost/result sections show pending, not stale zeros.
- Queued / running state: Map `queued` / `running`; reviewed result may say not available yet; do not treat preliminary demographics as official.
- Partial-result state: `partial` — show what is reviewed-safe vs failed buckets; retry only failed portion; costs show recorded amounts without implying a second debit.
- Failed state: `failed` + `retry.lastError`; `canRetry: true`; cost fields only if already persisted for a prior billable attempt.
- Retrying state: `retrying`; disable duplicate retry clicks; show same `idempotencyKey`.
- Complete state: `complete` — show reviewed summary + confidence; show both cost lines with distinct labels; never a single ambiguous "Total usage cost".
- Stale-data state: If `updatedAt` older than poll interval / user navigates back, show last-fetched time and refresh control.
- Accessibility requirements:
  - Section headings already use `aria-labelledby`; keep that.
  - Status must not rely on color alone (text + status word).
  - Focus order: header → job → cost → result → retry control.
  - Screen reader: announce status changes; cost labels must be associated with values (`dt`/`dd` or explicit `aria-describedby`).
- Metadata leakage risks:
  - Do not render provider credentials (`MockAuthPool`), provider balances, routing/auth round-robin weights, raw prompts, or raw third-party payloads.
  - Do not expose internal `GET /api/analysis/:jobId` as the console data source (raw job may include unreviewed demographics).



## 4. Backend / API Contract

- Create or replay job request:
  - `POST /api/analysis` body: `{ userId: string, dataUrl: string }`.
  - Replay/retry: reuse `retry.idempotencyKey` (`analysis:${jobId}`); must not create a second billable debit for the same key (behavior to enforce when implementing retry — currently key is projected only).
- Job status response (console):
  - `status`: `queued | running | partial | failed | retrying | complete`.
  - Timestamps: `createdAt`, `updatedAt`, `completedAt?`.
- Reviewed result response:
  - `reviewedResult: { summary, confidence, reviewedAt? }`.
  - Empty copy when no reviewed demographics: already defined in mapper.
- Usage/cost display response:
  - `usage: { officialUsageCostCents, officialUsageCostLabel, payablePrepaidDebitCents, payablePrepaidDebitLabel, prepaidMultiplier }`.
  - Defaults today if unset: 10000 / 4000 / 0.4 — matches the ticket arithmetic; treat as **demonstration defaults**, not proof of live ledger state.
- Error response:
  - Prefer `AnalysisApiErrorResponse`: `VALIDATION_ERROR | NOT_FOUND | PROVIDER_FAILURE | PARTIAL_PROCESSING | RETRY_EXHAUSTED` with `retryable` + optional `traceId`.
  - Today: Nest `NotFoundException` on missing job; align later without breaking clients if possible.
- Idempotency / replay protection:
  - Console exposes `retry.idempotencyKey`.
  - Gap: no enforced ledger/idempotency store yet; create path always allocates a new `jobId`.
- Compatibility expectations:
  - Customer UI must consume `/console` DTO, not raw job.
  - Label strings are part of the contract for this challenge; UI should not rename "Official usage cost" back to "Total usage cost".
  - Frontend and backend may roll independently only if `/console` fields remain additive and labels stay unambiguous.



## 5. Root-Cause Hypotheses Before Code

1. **Primary (most likely): ambiguous UI / ticket labeling, not undercharging.**
  - $100 and $40 with multiplier 0.4 are consistent with `officialUsageCostCents` vs `payablePrepaidDebitCents`.
  - Ticket phrase "Total usage cost" collapses two different concepts into one label → Sales/Finance conflict.
  - Code already separates fields and labels in `UsageCostDisplay`; console HTML is not wired and still reads as incomplete / ambiguous.
2. **Secondary: console uses wrong API / shows unreviewed result as official.**
  - Raw `GET /api/analysis/:jobId` or create-time random demographics (`confidence: 0.3`) plus `delayedUpdate` race can surface non-official "results".
  - Worker completion can be overwritten or confused with preliminary data.
3. **Tertiary (not evidenced in ledger code): double billing on retry.**
  - No separate wallet/ledger collection found; retry is not implemented end-to-end.
  - Risk is real if retry later calls create without idempotency — characterize before enabling debit side effects.
  - Do **not** rewrite historical ledger entries based on this ticket alone.



## 6. Non-Goals

- Rewriting the worker, queue, or Mongo access layer.
- Implementing a full billing/ledger platform or migrating wallet storage.
- Changing provider auth pool, routing weights, or provider balances.
- Rewriting historical ledger entries to "fix" the $100 vs $40 display.
- Building a full design system or new frontend framework.
- Promoting / mutating the public canary in place as part of the labeling fix (see release plan).
- Fixing every race in `delayedUpdate` unless required to stop leaking unreviewed results on the console path.



## 7. Blast Radius

- Affected UI components: console HTML (job / cost / reviewed result sections) and any small client script that binds `/console`.
- Affected endpoints: primarily `GET /api/analysis/:jobId/console`; possibly thin helpers in `analysis-contract.ts`. Raw create/get may stay for internal use.
- Affected customer-facing display: cost labels, status text, reviewed summary only.
- Affected billing / ledger behavior: **none intended**. Preserve official cents, payable cents, and multiplier semantics.
- Affected AI result behavior: only which projection is shown as reviewed (filter preliminary/unreviewed if required).
- Affected provider / routing behavior: **none**.
- Affected release state: prefer shipping label/console fix via stable-compatible path; do not hot-patch public canary image B in place.
- Metadata leakage risk: medium if console binds raw job or dumps third-party payload; keep `ReviewedAiResult` boundary.



## 8. Validation Plan

- Characterization tests:
  - Lock `toConsoleAnalysisJob` defaults: official 10000, payable 4000, multiplier 0.4, distinct labels.
  - Status mapping table for all `AnalysisStatus` values.
- API contract tests:
  - `/console` response shape matches `AnalysisJobApiResponse`.
  - Assert response does **not** include provider credentials, auth pool, or raw `ThirdPartyApiResponse`.
- UI/component tests:
  - Cost section renders both labels; never a single "Total usage cost" for payable.
  - Complete / failed / retrying text states.
- End-to-end or smoke checks:
  - `POST /api/analysis` → poll `GET /api/analysis/:jobId/console` → observe status progression and reviewed/cost fields.
  - Manual or scripted open of `/api/console` after wiring.
- Accessibility checks:
  - Keyboard reach retry control; status announced as text; label/value association.
- Release checks:
  - Record stable/canary images and weights before any deploy; rollback target = current stable image A.
  - Smoke: availability, UI labels, `/console` contract, no ledger mutation.
- Evidence to paste into final report:
  - Test command output; sample `/console` JSON; screenshot or HTML snippet of cost labels; release-command-log entry.



## 9. AI Recommendation Review


| AI suggestion                                                                                        | Accepted / rejected / modified                        | Human reasoning                                                                                       |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Treat $40 debit as undercharging and "fix" ledger up to $100                                         | **Rejected (AI draft stance; pending human confirm)** | Arithmetic matches prepaid multiplier; challenge doc says good fix may be labeling, not ledger change |
| Immediately patch public canary image B in place                                                     | **Rejected**                                          | `canaryHasPublicTraffic: true`; AGENTS.md forbids updating canary with public traffic directly        |
| Rewrite historical ledger entries so official == payable                                             | **Rejected**                                          | Would destroy reporting semantics; official and payable are intentionally separate                    |
| Wire console to `GET /api/analysis/:jobId/console` and render `UsageCostDisplay` labels              | **Accepted as proposed direction**                    | Matches existing contract; smallest customer-facing fix                                               |
| Hide/create-path preliminary demographics from reviewed console until COMPLETED (or explicit review) | **Accepted as proposed direction (scoped)**           | Prevents "official result" confusion; does not require worker rewrite                                 |
| Implement full wallet service + double-entry ledger now                                              | **Rejected**                                          | Out of scope; no evidence of ledger bug in repo                                                       |
| Change provider auth pool / balances while debugging cost labels                                     | **Rejected**                                          | Unrelated `balance` meaning; leakage and blast-radius risk                                            |




### Release safety plan (spec-level; details in `release-command-log.md` before any deploy)


| Item                       | Observed / planned                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stable image               | `registry.example.com/gateway:phase0-a17f3d2`                                                                                                                          |
| Canary image               | `registry.example.com/gateway:phase1-b93c1a8`                                                                                                                          |
| Stable / canary weights    | 99 / 1                                                                                                                                                                 |
| Canary has public traffic? | **Yes**                                                                                                                                                                |
| Rollback target            | Stable image A at 100% (or restore prior weights)                                                                                                                      |
| Safe action direction      | Do not mutate canary B in place; freeze or complete Phase 1 observation decision separately; ship urgent console/label fix from a base compatible with stable contract |
| Unsafe action              | Hot-patch canary with urgent Phase 2 while public traffic is live without rollback plan                                                                                |




### Proposed smallest code scope (after human accepts this spec)

1. Bind console UI to `/api/analysis/:jobId/console` (one job detail path is enough).
2. Render official vs payable labels from contract; remove ambiguous "Total usage cost" wording if it appears.
3. Only show reviewed result when status is `complete` (or explicitly reviewed); otherwise show empty/partial copy.
4. Add characterization + contract tests for cost fields and non-leakage.
5. Do **not** change cents defaults or invent ledger rewrites unless Part 2 decision-log proves a debit bug.

