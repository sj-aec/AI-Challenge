# Part 1 — UI/API Billing Semantics Incident

> README Part 2 / docs “Part 1: Cost Label Incident”.
> Decisions recorded in `solutions/decision-log.md` (2026-07-16). No application code changed in this step.

## 1. Business Glossary


| Term                       | Meaning in this incident                                                                                      | Source of truth                                                                                 | Must not be confused with                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| customer balance           | Remaining funds in Acme Team prepaid wallet after debits                                                      | Prepaid wallet / ledger (ticket asserts $40 debit; no separate wallet collection in-repo)       | Provider balance / load-balancing weight                               |
| provider balance           | Upstream provider account funds or quota                                                                      | Provider systems (out of scope; must not appear in console)                                     | Customer wallet                                                        |
| load balance               | Traffic or auth-slot distribution weight / rotation                                                           | Release weights in ops state; auth round-robin in `MockAuthPool`                                | Money                                                                  |
| official cost / total cost | List-price usage for reporting ($100.00 = 10000 cents). Ticket “Total usage cost” was this concept mislabeled | `AnalysisJob.officialUsageCostCents` → `usage.officialUsageCostCents`                           | Actual payable debit                                                   |
| actual cost / payable cost | Amount charged to prepaid wallet ($40.00 = 4000 cents)                                                        | `AnalysisJob.payablePrepaidDebitCents` → `usage.payablePrepaidDebitCents`                       | Official list price                                                    |
| raw usage event            | Upstream/gateway metering event before ledger posting                                                         | Not modeled as its own store in this repo                                                       | Ledger entry                                                           |
| ledger entry               | Posted customer debit/credit for a billable job                                                               | Target: immutable ledger keyed by job/idempotency; today approximated by payable field + ticket | Dashboard aggregate                                                    |
| team prepaid multiplier    | Customer package factor 0.4 relating payable ≈ official × multiplier                                          | `prepaidMultiplier` on job / `UsageCostDisplay`                                                 | Provider discount                                                      |
| API cost field             | Structured cents + label fields on `UsageCostDisplay`                                                         | `@senior-challenge/shared-types` + `/console` mapper                                            | UI label invented in HTML / ledger column name                         |
| dashboard label            | Text shown next to amounts in the console                                                                     | `officialUsageCostLabel`, `payablePrepaidDebitLabel`                                            | Source-of-truth numeric value itself                                   |
| reviewed AI result         | Customer-safe insight summary + confidence                                                                    | `reviewedResult` on `AnalysisJobApiResponse`                                                    | Raw model output / provider metadata / preliminary random demographics |




## 2. Incident Classification

Is this a wrong debit, wrong UI label, wrong API DTO, wrong aggregate, double billing bug, or something else?

**Primary: wrong / ambiguous UI label (and incomplete console wiring), not a wrong debit.**

Evidence:

- Shared contract already separates official list-price usage from payable prepaid debit (`UsageCostDisplay`).
- Mapper defaults are `officialUsageCostCents = 10000`, `payablePrepaidDebitCents = 4000`, `prepaidMultiplier = 0.4`, which match the ticket arithmetic.
- Console HTML is not bound to `GET /api/analysis/:jobId/console` and still shows placeholder / ambiguous cost messaging.
- No in-repo wallet/ledger module shows a $100 debit that should have been $40, or vice versa.

Secondary risks (not the incident root cause, but real):

- Showing create-time preliminary demographics as an “official result”.
- Future retry without idempotency could double-debit (key is projected, not enforced against a ledger yet).

Not classified as: proven undercharge, proven double billing, or need to rewrite historical ledger rows.

## 3. Source-Of-Truth Map

```text
CreateAnalysisRequest / CSV dataUrl
  -> POST /api/analysis
  -> MongoDB analysis_jobs (jobId, status, optional demographics, optional cost fields)
  -> MQ AnalysisRequested
  -> Worker AnalysisProcessor (PROCESSING -> COMPLETED|FAILED + demographics)
  -> GET /api/analysis/:jobId/console
       -> usage.officialUsageCostCents + officialUsageCostLabel   (official reporting)
       -> usage.payablePrepaidDebitCents + payablePrepaidDebitLabel (customer pays)
       -> usage.prepaidMultiplier
       -> reviewedResult (customer-safe projection)
       -> retry.idempotencyKey
  -> Console UI (must render labels from DTO; must not invent "Total usage cost")
```

Required challenge answers:


| Question                                                                                        | Answer                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source of truth for **customer balance**                                                        | Prepaid wallet / ledger (out-of-band in this repo). Console must display **payable debit**, not invent a second wallet balance from official usage.                                                                                                                                                                  |
| Source of truth for **official usage reporting**                                                | `AnalysisJob.officialUsageCostCents` projected as `usage.officialUsageCostCents` on `/console`.                                                                                                                                                                                                                      |
| Source of truth for **reviewed AI analysis results**                                            | `reviewedResult` on `AnalysisJobApiResponse` (derived from job demographics only when customer-safe). Not raw `ThirdPartyApiResponse`, not create-time random demographics.                                                                                                                                          |
| Should prepaid multiplier affect raw usage, ledger debit, API labels, dashboard labels, or all? | It relates **payable debit** to official list usage and may be **shown** as metadata. It must **not** rewrite official usage cents downward, must not be treated as provider discount, and must not touch load-balancing. Official reporting field stays list price; payable/ledger uses the prepaid package amount. |
| Rewrite historical ledger entries?                                                              | **No.** Fix labels/contracts going forward. Rewrite only if a proven debit bug appears (none proven).                                                                                                                                                                                                                |




## 4. API And UI Contract

- API fields returned (`GET /api/analysis/:jobId/console` → `AnalysisJobApiResponse`):
  - `id`, `userId`, `sourceDataUrl`, `status`, timestamps
  - `usage.officialUsageCostCents`, `usage.officialUsageCostLabel`
  - `usage.payablePrepaidDebitCents`, `usage.payablePrepaidDebitLabel`
  - `usage.prepaidMultiplier`
  - `reviewedResult.summary`, `reviewedResult.confidence`, `reviewedResult.reviewedAt?`
  - `retry.canRetry`, `retry.idempotencyKey`, `retry.lastError?`
- UI labels rendered:
  - Exactly **Official usage cost** and **Payable prepaid debit** (from DTO labels).
  - Show multiplier as explanatory metadata (e.g. “Team prepaid multiplier: 0.4”).
  - Do **not** use a single line “Total usage cost” for either amount.
- Empty/loading/error states affected:
  - Empty: no fabricated $100/$40.
  - Loading: pending placeholders, not stale costs.
  - Failed/retrying: show `lastError` / retry eligibility; do not imply a second debit.
  - Complete: both cost lines + reviewed result.
- Internal fields that must not be exposed:
  - Provider credentials / auth pool entries
  - Provider balances
  - Routing / rotation weights
  - Raw prompts
  - Raw `ThirdPartyApiResponse` / unreviewed preliminary demographics presented as official
- Compatibility expectation for older frontend/backend versions:
  - New UI must tolerate missing optional job cost fields by using mapper defaults **or** explicit empty state (prefer explicit once persistence exists).
  - Backend `/console` should remain additive; raw `GET /:jobId` stays internal and is not the customer contract.
  - Frontend and backend can roll independently only while both cost label fields remain present and unambiguous.



## 5. Fix Plan

- Layer to change:
  - Console UI: bind to `/console`, render both cost labels, status, reviewed result, retry affordance.
  - Optionally tighten `toReviewedResult` / UI gating so non-complete jobs do not look “official”.
  - Tests: characterization + contract + label rendering + non-leakage.
- Layers explicitly not changed:
  - Ledger amounts / historical rows
  - Provider auth pool, provider balances, load-balancing / release weights
  - Worker orchestration rewrite
  - Hot-patch of public canary image in place
- Historical data treatment:
  - Leave as-is; no backfill that forces official == payable.
- Idempotency risk:
  - `idempotencyKey` is already projected; enforce before any billable retry path so replay cannot double-debit.
- Customer-facing wording risk:
  - Replacing “Total usage cost” with two explicit labels resolves Sales/Finance conflict without changing money moved.
- Accessibility risk:
  - Keep `dt`/`dd` (or equivalent) association; status as text not color-only; announce updates.



## 6. Verification Evidence

Code inspection evidence (pre-implementation, 2026-07-16):

```text
apps/legacy-app/src/analysis/analysis-contract.ts
  DEFAULT_OFFICIAL_USAGE_COST_CENTS = 10000   # $100.00 official
  DEFAULT_PAYABLE_PREPAID_DEBIT_CENTS = 4000  # $40.00 payable
  DEFAULT_PREPAID_MULTIPLIER = 0.4
  officialUsageCostLabel = 'Official usage cost'
  payablePrepaidDebitLabel = 'Payable prepaid debit'

packages/shared-types/src/types.ts
  UsageCostDisplay separates official vs payable fields/labels
  ReviewedAiResult excludes raw prompts / provider metadata by design

ops/current-rollout-state.json
  canaryHasPublicTraffic: true  # do not patch canary in place for this fix
```

Automated checks after Part 4 wiring (`pnpm --filter legacy-app test`, 2026-07-16):

```text
PASS official vs payable labels and defaults
PASS persisted cost cents are preserved
PASS reviewed result gated until COMPLETED
PASS retry idempotency key; no provider metadata leak
PASS console status mapping
5 test(s) passed
```

- [x] Official list-price usage preserved (10000 cents)
- [x] Payable prepaid debit preserved (4000 cents)
- [x] Provider balance not read/written (no provider balance fields in `/console` JSON)
- [x] Load-balancing / auth rotation weights not touched or leaked
- [x] Retry uses same `idempotencyKey` (`analysis:${jobId}`)
- [x] UI renders both unambiguous labels from DTO (no sole “Total usage cost”)
- [x] Raw prompts, provider metadata, routing data absent from console payload

Ledger semantics were not mutated. Full notes: `solutions/test-evidence.md`.