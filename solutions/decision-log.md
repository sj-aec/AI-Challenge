# Decision Log

> Required. Record semantic and contract decisions before modifying billing, usage, routing, failover, release, API, or customer-facing UI behavior.
>
> Filled 2026-07-16 from code inspection + `solutions/spec.md`. No ledger/wallet rewrite until a debit bug is proven.

## Business And Product Glossary

| Term | Meaning in this task | Source of truth | Must not be confused with |
|---|---|---|---|
| balance | Customer team prepaid wallet remaining funds (ticket context: wallet was debited $40) | Prepaid wallet / ledger store (not a separate collection in this repo; ticket + `payablePrepaidDebitCents` assert the debit) | Provider account balance; load-balancing / auth-pool rotation weight; Mongo “balance” metaphors |
| account | Customer / team tenant (Acme Team) identified by `userId` on the analysis job | Customer identity on `AnalysisJob.userId` | Provider account; upstream credential in `MockAuthPool`; logged-in console operator identity (not modeled) |
| usage | Job-scoped usage amounts projected to the console as `UsageCostDisplay` | `AnalysisJob.officialUsageCostCents` / `payablePrepaidDebitCents` (defaults applied in `toUsageCostDisplay`) | Raw gateway event stream; auth-pool `lastUsage` timestamps; UI click events |
| total cost | Ambiguous ticket/UI phrase (“Total usage cost”); in this incident it referred to **official list-price usage** ($100) | Prefer never using this phrase; use `officialUsageCostLabel` | Customer payable amount ($40) |
| actual cost | Ticket wording for the amount the customer paid; maps to **payable prepaid debit** ($40) | `AnalysisJob.payablePrepaidDebitCents` / ledger debit for that job | Official list price; provider settlement |
| payable debit | Amount deducted from the team prepaid wallet for the job | `payablePrepaidDebitCents` (+ future ledger entry keyed by job / idempotency key) | Official usage reporting |
| dashboard label | Customer-visible copy rendered in the console | `UsageCostDisplay.officialUsageCostLabel` and `payablePrepaidDebitLabel` (UI must render these, not invent “Total usage cost”) | Ledger column name; raw API property name alone; internal metrics |
| API DTO | Customer console contract `AnalysisJobApiResponse` | `packages/shared-types` + `GET /api/analysis/:jobId/console` | Frontend-only copy; Mongo document shape; raw `GET /api/analysis/:jobId` |
| generated result | Model / worker output before customer-safe review | Worker-written `demographics` / raw `ThirdPartyApiResponse` | Reviewed insight shown to customers; exported QBR report |
| upload job | One analysis workflow instance for a CSV/`dataUrl` | `analysis_jobs` document keyed by `jobId` | File blob itself; a single worker attempt; the final customer report |
| retry | Idempotent replay of a failed/partial job using `retry.idempotencyKey` (`analysis:${jobId}`) | Same `jobId` + idempotency key; must not create a second billable debit | Brand-new customer request; new `POST /api/analysis` without key; new billable event |
| stable | Deployment stable target group / image currently serving ~99% traffic | `ops/current-rollout-state.json` → `stableImage` | Git branch named `stable`; “stable API contract” (related but distinct) |
| canary | Public traffic canary (~1%) currently observing Phase 1 label changes | Same ops file → `canaryImage`, `canaryHasPublicTraffic: true` | Private shadow canary with no public traffic |

## Decision Entries

### 2026-07-16 21:07 — Incident is label/contract presentation, not undercharging

- Context: Console showed ~$100 “Total usage cost” while prepaid wallet debited $40 with multiplier 0.4. Finance feared undercharge; Sales feared inconsistency.
- Decision: Classify as **wrong / ambiguous UI label** (and incomplete console wiring), not a wrong debit. `$100` = official list-price usage; `$40` = payable prepaid debit; `0.4` = team prepaid multiplier. Arithmetic is consistent (`100 × 0.4 = 40`).
- Source of truth: `UsageCostDisplay` fields on `GET /api/analysis/:jobId/console`; wallet debit asserted by ticket + `payablePrepaidDebitCents`.
- API / UI contract impact: UI must show both labeled lines from the DTO; ban ambiguous “Total usage cost” as the sole cost line.
- Alternatives rejected: Rewrite ledger to $100; treat payable as “wrong” and force debit = official.
- Risk: If a real double-debit exists later, this classification would be incomplete — characterize retry before enabling billable replay.
- Verification: Contract tests lock 10000 / 4000 / 0.4 defaults and distinct labels; UI test asserts both labels render.

### 2026-07-16 21:07 — Official usage and payable debit stay separate

- Context: Shared types already document intentional separation of official usage reporting vs prepaid debit.
- Decision: Keep `officialUsageCostCents` and `payablePrepaidDebitCents` as independent persisted/projected values. Multiplier explains the relationship; it does not collapse the two fields into one.
- Source of truth: `AnalysisJob` cost fields → `toUsageCostDisplay`.
- API / UI contract impact: Both cents fields and both labels remain required on the console contract.
- Alternatives rejected: Single `cost` field; deriving payable only in the UI without API fields.
- Risk: Defaults (10000/4000/0.4) can mask missing persistence if worker never writes costs — future work should persist on billable completion.
- Verification: Characterization test on `toConsoleAnalysisJob` / `toUsageCostDisplay`.

### 2026-07-16 23:55 — Worker persists billing snapshot; contract stops default-masking

- Context: `toUsageCostDisplay` applied 10000/4000/0.4 defaults even for `PENDING` jobs, so queued tasks looked already billed. Decision-log flagged this as residual risk.
- Decision: Worker writes `officialUsageCostCents`, `payablePrepaidDebitCents`, `prepaidMultiplier` on `COMPLETED` via shared `createTeamBillingSnapshot()`. Contract sets `usage.snapshotAvailable = false` until all three fields exist; UI shows "Pending billing snapshot" instead of dollar amounts.
- Source of truth: Mongo `analysis_jobs` cost fields after worker completion; `hasBillingSnapshot()` guard in contract mapper.
- API / UI contract impact: `UsageCostDisplay` gains `snapshotAvailable`; queued/running jobs no longer show $100/$40.
- Alternatives rejected: Keep mapper defaults for demo convenience; derive payable only in UI.
- Risk: FAILED/PARTIAL jobs without completion may never get a snapshot — acceptable; retry path must not double-debit when snapshot is later written.
- Verification: Characterization tests for `snapshotAvailable` false on PENDING and true on COMPLETED with persisted fields; worker `updateJobWithResults` spreads billing snapshot.

### 2026-07-16 21:07 — Prepaid multiplier scope

- Context: Ticket and package use team prepaid multiplier 0.4.
- Decision: Multiplier applies to **how payable debit relates to official list usage** (and may be shown as explanatory metadata). It must **not** rewrite raw official usage reporting downward, must **not** be confused with provider discount, and must **not** change load-balancing weights.
- Source of truth: `prepaidMultiplier` on job / `UsageCostDisplay`.
- API / UI contract impact: Expose multiplier alongside the two cost lines; do not replace official cents with `official × multiplier` in reporting fields.
- Alternatives rejected: Apply multiplier to official usage; apply to provider settlement; apply to routing weights.
- Risk: Readers may still think “usage is $40” if UI highlights only payable.
- Verification: Assert official cents unchanged when multiplier is 0.4; payable remains 4000 in fixture.

### 2026-07-16 21:07 — Do not rewrite historical ledger entries

- Context: Challenge asks whether history should be rewritten to “fix” the display.
- Decision: **No.** Historical debits stay as recorded. Fix presentation and contracts going forward. Only append compensating entries if a proven debit bug is found (none proven in-repo).
- Source of truth: Immutable ledger semantics (target); current repo has no separate ledger collection.
- API / UI contract impact: None to historical rows; UI/API labels only.
- Alternatives rejected: Backfill all jobs so official == payable; delete/rewrite past debit rows.
- Risk: Finance reports that wrongly summed “Total usage cost” may still need a reporting glossary, not a data rewrite.
- Verification: Document “no ledger mutation” in tests / release smoke checklist.

### 2026-07-16 21:07 — Customer console reads `/console` DTO only

- Context: Raw `GET /api/analysis/:jobId` returns internal `AnalysisJob` including early demographics; `/console` projects safe contract.
- Decision: Customer-facing console binds exclusively to `GET /api/analysis/:jobId/console`. Reviewed result shown only when status is customer-safe (`complete`, or explicit review rule); do not treat create-time preliminary demographics as official.
- Source of truth: `ReviewedAiResult` from `toReviewedResult` with status gating in UI (and later mapper if needed).
- API / UI contract impact: Console must not dump raw job or `ThirdPartyApiResponse`.
- Alternatives rejected: Point UI at raw job endpoint; show preliminary demographics as “official result”.
- Risk: `delayedUpdate` race remains in create path; UI gating mitigates customer exposure without a full worker rewrite.
- Verification: Response shape tests + assert absence of provider credentials / raw provider payload keys.

### 2026-07-16 21:07 — Unrelated “balance” meanings stay untouched

- Context: Overloaded term `balance` also covers provider balances and load-balancing weights.
- Decision: Cost-label fix must not read, write, or display provider balances, auth-pool credentials, or routing/rotation weights.
- Source of truth: N/A (explicit non-touch).
- API / UI contract impact: Console already warns against leaking these; keep that boundary.
- Alternatives rejected: “Debug cost” by logging provider balance into UI.
- Risk: Future retry/billing code might accidentally join provider metrics — keep tests for non-leakage.
- Verification: Static/contract assertions that `/console` JSON lacks auth pool / provider balance / weight fields.
