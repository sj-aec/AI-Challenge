# Part 2 — Interrupted UI/API Rollout Plan

> README Part 3 / docs “Interrupted Rollout”.
> Companion: `solutions/release-command-log.md`. Decisions align with billing semantics in `decision-log.md` (labels only; no ledger mutation).

## 1. Current State Evidence

| Field | Observed value | Evidence source |
|---|---|---|
| stable image | `registry.example.com/gateway:phase0-a17f3d2` (A) | `ops/current-rollout-state.json` |
| canary image | `registry.example.com/gateway:phase1-b93c1a8` (B) | same |
| stable traffic weight | 99 | same |
| canary traffic weight | 1 | same |
| canary has public traffic? | **true** | same |
| Phase 1 promoted? | **No** — observing only | `phase1Status` |
| Phase 1 change | team prepaid usage reporting labels and dashboard aggregation | `phase1ChangeSummary` |
| frontend asset version | Not separately versioned in ops file; assume coupled to gateway image tag for this challenge | ops + legacy-app console HTML |
| API contract version | Customer contract = `AnalysisJobApiResponse` / `GET /api/analysis/:jobId/console` (labels already distinct in code on A-era contract) | `packages/shared-types`, `analysis-contract.ts` |
| maintenance jobs on canary | false | ops file |
| urgent deadline | 60 minutes | ops + `ops/urgent-phase2-ticket.md` |

## 2. Phase 1 Freeze Decision

- Decision: **Freeze and unwind public Phase 1 traffic** (canary weight → 0, stable → 100). Do **not** promote image B. Do **not** continue raising canary %.
- Reason:
  - Canary already has public traffic; challenge forbids updating that canary in place.
  - Phase 1 is unvalidated (not promoted) and overlaps the same label/aggregation domain as the urgent fix — continuing it under QBR pressure expands ambiguity.
  - Draining returns 100% of customers to known image A, which is the clear rollback target.
- What must not happen next:
  - Hot-patch image B while weight > 0 / `canaryHasPublicTraffic: true`
  - Promote B to stable to “save time”
  - Mutate ledger so `$100` display becomes `$40`

## 3. Phase 2 Base Decision

Should the urgent patch be based on stable image A or Phase 1 canary image B?

- Decision: **Base Phase 2 on stable image A → build new image C.** Do not base the urgent patch on B.
- Dependency evidence:
  - Phase 1 (B) = labels + **dashboard aggregation** (broader, unproven).
  - Phase 2 (urgent) = customer-facing **cost display** clarity (official vs payable). Billing decision: money is already correct; fix presentation.
  - Combining by stacking Phase 2 onto B would ship unpromoted aggregation under deadline.
  - Separating: freeze/abandon B for now; ship A+label/console fix as C; revisit Phase 1 aggregation only after QBR / new observation.
- Frontend/backend compatibility evidence:
  - Backend `/console` DTO already exposes `officialUsageCostLabel` and `payablePrepaidDebitLabel`.
  - Primary gap is console UI wiring/copy (“Total usage cost”), so patched UI against stable API is the intended minimal pair.
  - If any API additive field is needed, ship it in C together with UI (same image) to avoid mixed versions during the 60-minute window.
- Rollback target: **Image A (`phase0-a17f3d2`) at 100% ALB weight** at every step.

## 4. Compatibility Matrix

| Frontend version | Backend/API version | Safe? | Reason |
|---|---|---|---|
| stable UI (A) | stable API (A) | Yes (baseline) | Current majority path; labels may still be ambiguous in incomplete console |
| stable UI (A) | canary API (B) | **No / avoid** | 1% already mixed; Phase 1 aggregation may change dashboard meaning without matching UI |
| patched UI (C) | stable API (A contract) | **Yes** | Preferred: UI consumes existing `/console` labels; no ledger change |
| patched UI (C) | patched API (C) | **Yes** | Safest if any additive DTO fields ship with UI in one image |
| patched UI (C) | canary API (B) | **No** | Crosses unpromoted Phase 1 with Phase 2; undefined aggregation + new labels |
| stable UI (A) | patched API (C) | Conditional | Only if C is strictly additive and old UI ignores new fields; still prefer coupled C deploy under deadline |

## 5. High-Availability Sequence

```text
1. Record ops snapshot; freeze Phase 1 (no promote, no weight increase).
2. Unwind public canary: ALB stable=100, canary=0. Rollback target = A@100%.
3. Build image C from A + Phase 2 patch (console labels / /console bind; no ledger mutation).
4. Deploy C as a NEW canary at weight 0% (do not update B in place under public traffic).
5. Smoke C privately/at 0%: availability, /console contract, UI labels, reviewed result, ledger unchanged, no metadata leak.
6. If time allows: canary weight 1% on C → re-smoke → promote C to stable / 100%.
7. Leave Phase 1 image B not promoted; schedule separate revisit for aggregation if still needed.
```

Shortest path if clock is critical after step 5 passes: promote C quickly, but **never skip drain of public B** and **never skip ledger-semantics smoke**.

## 6. Customer-Invisibility Proof

- API availability check:
  - `GET /api/health` (or equivalent) on stable and on C before weight > 0; zero 5xx budget for cutover window.
- Dashboard/customer-facing check:
  - Open `/` or `/api/console`; page loads; job detail path works for a known `jobId`.
- UI label check:
  - Visible strings include **Official usage cost** and **Payable prepaid debit**.
  - Must **not** show a sole **Total usage cost** line that customers read as wallet debit.
  - Example fixture: official `$100.00` (10000 cents) and payable `$40.00` (4000 cents) with multiplier `0.4` both visible and distinct.
- AI result visibility check:
  - `reviewedResult.summary` / confidence shown only for customer-safe status; no raw provider payload.
- Billing semantic check:
  - `/console` JSON still has separate `officialUsageCostCents` and `payablePrepaidDebitCents`.
  - Values for the incident fixture remain 10000 and 4000 (or job-persisted equivalents) — **not** rewritten so both equal 10000 or both equal 4000.
- Ledger idempotency check:
  - No new ledger write API called by the label patch.
  - Retry (if exercised) reuses `idempotencyKey` `analysis:${jobId}`; test double shows a single debit.
- Provider/internal metadata leakage check:
  - Response/HTML lack auth-pool credentials, provider balances, routing weights, raw prompts.

### Smoke evidence status

Planned checks above are the gate. **No live ALB/deploy command output exists in this workspace session**; paste operator output into `release-command-log.md` when executing.

## 7. Final State

- Stable image: **Target:** C (A + Phase 2). **Immediate after Phase 1 drain:** A.
- Canary image: C during prove-out; B retired from traffic / not promoted.
- Frontend asset version: tagged with image C.
- API contract version: `AnalysisJobApiResponse` on C (additive only if needed).
- ALB weights: drain 100/0 → prove 99/1 on C → promote 100/0.
- Remaining Phase 1 disposition: **Frozen and unwound from public traffic; not promoted;** aggregation follow-up is a separate rollout after QBR.
- Remaining risks:
  - Brief loss of Phase 1 canary behavior for the prior 1% when drained.
  - Deadline pressure to skip graduated canary on C — mitigate with mandatory smokes even if promote is fast.
  - Console still incomplete until Part 4 code slice lands; this release plan assumes the Phase 2 patch content is exactly that minimal label/wiring fix.
