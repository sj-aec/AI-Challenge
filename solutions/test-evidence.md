# Test Evidence

## Contract characterization (Part 4)

Command:

```bash
pnpm --filter legacy-app test
```

Observed output (2026-07-16):

```text
PASS official vs payable labels and defaults
PASS persisted cost cents are preserved
PASS reviewed result gated until COMPLETED
PASS retry idempotency key; no provider metadata leak
PASS console status mapping

5 test(s) passed
```

What this proves:

- Official usage (10000 cents / $100.00) and payable prepaid debit (4000 cents / $40.00) stay separate with distinct labels.
- Labels are not collapsed to "Total usage cost".
- Preliminary demographics are not returned as reviewed results until status is COMPLETED.
- Retry exposes a stable `analysis:${jobId}` idempotency key.
- Console contract JSON does not include provider credentials, provider balance, routing weight, or prompt fields.

## Local E2E smoke (2026-07-16)

Commands:

```bash
docker compose up -d
pnpm start:legacy
curl -sS http://localhost:3000/api/health
curl -sS -X POST http://localhost:3000/api/analysis \
  -H 'content-type: application/json' \
  -d '{"userId":"acme-team","dataUrl":"https://example.com/acme-qbr.csv"}'
curl -sS http://localhost:3000/api/analysis/<jobId>/console
curl -sS http://localhost:3000/api/console | head
```

Observed checks:

```text
PASS official 10000
PASS payable 4000
PASS official label
PASS payable label
PASS no Total usage cost in JSON
PASS reviewed gated (queued → no reviewed insight yet)
PASS idempotency analysis:<jobId>
PASS HTML Official usage cost
PASS HTML Payable prepaid debit
PASS HTML no Total usage cost
PASS HTML console fetch path
PASS root console
```

Sample job id: `d3dc1b09-1716-4358-9924-6741575a2f24`

Sample `/console` contract (queued): see `solutions/evidence/console-contract.json`

```json
{
  "status": "queued",
  "usage": {
    "officialUsageCostCents": 10000,
    "officialUsageCostLabel": "Official usage cost",
    "payablePrepaidDebitCents": 4000,
    "payablePrepaidDebitLabel": "Payable prepaid debit",
    "prepaidMultiplier": 0.4
  },
  "reviewedResult": {
    "summary": "No reviewed AI result is available yet.",
    "confidence": 0
  },
  "retry": {
    "canRetry": false,
    "idempotencyKey": "analysis:d3dc1b09-1716-4358-9924-6741575a2f24"
  }
}
```

Browser path: `http://localhost:3000/api/console` (also `http://localhost:3000/`).

### Worker completion path

After copying pending queue files from `apps/legacy-app/local-queue` → `apps/worker-service/local-queue` (local-dev cwd split) and running `pnpm start:worker`:

```text
t=1 status=queued
t=2 status=running
t=3 status=complete
PASS terminal status complete or failed
PASS costs still split (10000 / 4000)
PASS labels intact
PASS complete has reviewed summary
```

Terminal contract artifact: `solutions/evidence/console-contract-terminal.json`

Note: legacy-app and worker-service each use `process.cwd()/local-queue`. For local E2E, either copy events between dirs or start both with a shared working directory. This is a local-dev path quirk, not a billing semantics issue.

## Submission verify

```bash
pnpm run verify:submission
```

Last run: all required evidence checks passed.
