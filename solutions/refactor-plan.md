# Surgical FullStack Refactor Plan

> Completed alongside Part 4 wiring. Scope stays inside customer-console projection + one create-path race elimination. No application rewrite.

## 1. Target

- File: `apps/legacy-app/src/analysis/analysis-contract.ts` (primary); `apps/legacy-app/src/analysis/analysis.service.ts` (follow-on race elimination)
- Function / class / component:
  - `toReviewedResult` / `toConsoleAnalysisJob` (customer DTO builder)
  - `AnalysisService.createAnalysis` preliminary demographics + `delayedUpdate`
- Why this is in scope:
  - Support could not tell official vs payable cost, or which AI result was customer-safe.
  - Create path wrote random demographics immediately and re-wrote them after 2s, racing the worker — a concrete responsibility leak on the hot path that confuses “official result”.

## 2. Current Responsibility Leak

Smallest concrete leak (not a broad rewrite):

1. **DTO / display leak (fixed in contract):** customer console needed unambiguous cost labels and a reviewed-result boundary. Mapping already lived in `analysis-contract.ts`; the leak was treating any `demographics` (including create-time random data) as customer-safe reviewed output.
2. **Create-path leak (fixed surgically):** `createAnalysis` mixed (a) job identity persistence, (b) fake “quick” demographics, (c) queue publish, and (d) fire-and-forget `setTimeout` overwrite. That is one responsibility too many for the create hot path and is the root of preliminary-vs-official confusion.

Acceptable extractions used:

- keep / tighten one API DTO builder (`toConsoleAnalysisJob`)
- gate reviewed projection inside that builder
- remove the fake-demographics + delayed overwrite side path instead of adding more fallbacks

## 3. Characterization Test

- Existing behavior to lock:
  - Default official / payable / multiplier: `10000` / `4000` / `0.4`
  - Distinct labels: `Official usage cost` / `Payable prepaid debit` (never sole `Total usage cost`)
  - Non-COMPLETED jobs must not surface preliminary demographics as reviewed results
  - Retry exposes stable `idempotencyKey` `analysis:${jobId}`
  - Console JSON must not leak provider credentials / balances / routing weights / prompts
- Test file: `apps/legacy-app/test/analysis-contract.characterization.ts`
- Expected failure mode if behavior changes accidentally:
  - Collapsing costs into one field/label → Sales/Finance incident returns
  - Returning reviewed summary for `PENDING` with demographics → “official result” lie
  - Changing idempotency key format → retry double-debit risk

## 4. Extraction Boundary

- Extracted helper / function / component:
  - Customer projection remains in `analysis-contract.ts` (`toUsageCostDisplay`, `toReviewedResult`, `toConsoleStatus`)
  - Create path no longer invents reviewed-looking demographics; worker remains the writer of analysis demographics
- Inputs: `AnalysisJob` document fields only
- Outputs: `AnalysisJobApiResponse` for `GET /api/analysis/:jobId/console`
- Side effects: none in the mapper (pure). Create path side effects limited to DB save + MQ publish
- Frontend/backend contract impact:
  - UI binds only to `/console` DTO
  - Labels and cents semantics unchanged (no ledger mutation)
  - Reviewed result empty until `COMPLETED`
- Why this is the smallest safe boundary:
  - One module already owned the console contract
  - One boolean gate + removing a 2s overwrite beats a new billing service, new frontend framework, or worker rewrite
  - Characterization tests lock money labels before/after

### New behavior added (explicit)

- Reviewed AI result returned only when `job.status === 'COMPLETED'`
- Console HTML wired to create/load `/console` with separate cost lines
- Create path stops writing preliminary random demographics / `delayedUpdate`

### Old behavior preserved

- Official vs payable cents defaults and labels
- Status mapping enum
- Retry key shape
- Raw `GET /api/analysis/:jobId` still returns internal job (internal use)

## 5. Explicitly Rejected AI Rewrite Ideas

| Suggested rewrite | Why rejected |
|---|---|
| Rewrite worker in new language / new orchestration framework | Out of scope; does not fix label semantics; two-week blowup |
| New parallel billing/ledger service | No proven debit bug; creates second source of truth |
| New frontend framework / design system for the console | Challenge asks for smallest coherent path; HTML+contract is enough |
| Extract many helpers across DB, MQ, worker, auth pool | Violates “at most one focused helper/module” rule |
| Keep preliminary demographics and add more UI fallbacks | Prefers eliminating the race trigger over stacking fallbacks |
| Hot-patch public canary with the console fix in place | Canary has public traffic; release plan requires drain + base on stable A |

## 6. Verification

- Tests run: `pnpm --filter legacy-app test`
- UI or API evidence: `solutions/test-evidence.md`; console at `GET /` and `GET /api/console`
- Command output:

```text
PASS official vs payable labels and defaults
PASS persisted cost cents are preserved
PASS reviewed result gated until COMPLETED
PASS retry idempotency key; no provider metadata leak
PASS console status mapping
5 test(s) passed
```

- Remaining risk:
  - Retry is still advisory in UI (idempotency not enforced against a real ledger writer)
  - Worker transform quality / PARTIAL buckets not fully modeled
  - Live Mongo E2E browser path not required for characterization but still useful before promote
