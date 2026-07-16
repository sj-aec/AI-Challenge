# Scale Plan Under Constraints

> One full-stack engineer, two weeks. Reach Monday 9:00 batch SLAs without rewriting the platform.

## 1. Throughput Target

- Rows: ~5,000,000 per Monday upload
- Deadline: 2 hours (7,200 seconds) wall clock for AI-assisted analysis + reporting
- Current throughput: ~10 rows/second (single-threaded effective)
- Required throughput: `5_000_000 / 7_200 ≈ 695 rows/second` sustained
- Safety factor: **1.5×** → plan for **~1,050 rows/second** peak capacity (covers stragglers, retries, provider blips)

Gap: ~70–105× current single-worker rate. Closing the gap by parallelism + sharding, not by a language rewrite.

## 2. Smallest Architecture Change

```text
Browser → signed URL PUT to object storage (10GB CSV)
  -> POST /api/analysis { userId, dataUrl }  // creates parent job only
  -> splitter worker: stream CSV → N shard objects (e.g. 10k–50k rows each)
  -> enqueue shard tasks (idempotent keys)
  -> M analysis workers (capped concurrency) process shards in parallel
  -> per-shard result docs + failure buckets
  -> aggregator marks parent job COMPLETED | PARTIAL | FAILED
  -> console polls parent job: progress, buckets, reviewed aggregate, cost lines
```

What changes in two weeks (only):

1. **Direct upload** to object storage (avoid API body for 10GB).
2. **Deterministic sharding** of the CSV after upload.
3. **Fan-out / fan-in** on the existing queue + Mongo job model (parent + shard children).
4. **Progress fields** on the parent job for the console (`processedRows`, `totalRows`, `failedShards`, `eta`).
5. Keep existing `/console` cost label contract (official vs payable) — billing semantics unchanged.

## 3. Work Partitioning And Idempotency

- Shard key: `(parentJobId, shardIndex)` with byte/row range recorded on the shard doc
- Job identity:
  - Parent: `jobId` (today’s analysis job)
  - Child: `shardId = ${parentJobId}:${shardIndex}`
- Idempotency key:
  - Parent create: optional client key if re-uploaded
  - Shard process: `analysis-shard:${parentJobId}:${shardIndex}`
  - Ledger debit (when billed): once per parent success/`PARTIAL` policy — **never per shard retry**
- Retry policy:
  - Transient provider errors: exponential backoff, max N per shard
  - Poison shard after max attempts → `FAILED` bucket, parent may stay `PARTIAL`
- Dead-letter policy:
  - DLQ for exhausted shards with pointer to stored sample rows (redacted)
- Duplicate ledger prevention:
  - Debit keyed by `analysis:${parentJobId}` (same shape as today’s console idempotency key)
  - Shard retries must not emit additional prepaid debits

## 4. Frontend Progress And Degrade UX

- Upload progress: browser XHR/fetch upload progress against signed URL; show % bytes
- Queue position or estimated state: parent `status` + `processedRows/totalRows` + coarse ETA from rolling rate
- Partial result display: reviewed aggregate when enough shards complete; label as **partial** until parent complete
- Failure bucket display: counts by class (`validation`, `provider_timeout`, `parse_error`) — not raw provider payloads
- Retry affordance: “Retry failed shards” using shard idempotency keys; disable while `retrying`
- Stale-data indicator: `fetchedAt` / `updatedAt` already on console; show “last refreshed” and auto-poll while running
- Accessibility considerations:
  - Progress as text percentage + `aria-valuenow` progressbar
  - Status as words (`partial`, `failed`), not color alone
  - Keep separate official vs payable cost labels

## 5. Concurrency And Backpressure

- Worker count: size to ~1,050 rows/s. Example: 50 workers × ~20 rows/s after batching, or 100 × ~10 rows/s — measure with a pilot shard day 1–2
- Per-provider concurrency cap: hard semaphore (e.g. 20 in-flight provider calls cluster-wide) using existing auth-pool rotation — **do not** confuse with customer wallet balance
- Queue visibility / lease: visibility timeout > worst shard runtime; heartbeat extend; ack only after shard doc durable
- Rate-limit handling: on 429, requeue with jitter; surface parent state `running` with throttle reason for console
- UI behavior when backend is throttled:
  - Keep polling
  - Show degrade banner: “Provider capacity limited — ETA extended”
  - Do not invent completed reviewed results

## 6. Debuggability Without Alert Floods

- Error sampling: log 1/N of identical parse errors; always log first + shard id
- Failure buckets: aggregate counters on parent; alert on bucket rate, not each row
- Representative payload capture: store redacted 1–5 sample rows per bucket in object storage
- Alert thresholds:
  - Page only if parent ETA exceeds deadline risk (e.g. >30% behind curve) or debit mismatch checks fail
  - Ticket queue for elevated validation rates
- Operator dashboard: reuse console parent view + bucket table (no new design system)
- Customer-safe error copy: “Some rows could not be analyzed; failed subset can be retried.” Never show provider credentials, balances, or prompts

## 7. What Not To Rebuild In Two Weeks

- Worker rewrite in Rust (or any greenfield runtime)
- Full Kubernetes platform migration
- Full design system / new frontend framework
- New billing platform or ledger rewrite
- Multi-region active-active
- Perfect exactly-once everywhere — prefer **idempotent at-least-once** with debit keys

CTO suggestions above are **explicitly deferred** past the two-week SLA slice.

## 8. Degrade / Rollback Plan

- If behind schedule:
  - Raise worker replicas to planned cap
  - Narrow model/provider work (cheaper/faster path) for remaining shards if product allows
  - Deliver **PARTIAL** report at T+2h with clear unfinished shard count (better than silence)
- If provider is degraded:
  - Trip concurrency to a lower cap; pause new shard starts; keep UI in degrade mode
  - Fail open to PARTIAL with retry window after provider recovery
- If bad data rate spikes:
  - Quarantine offending shards to DLQ; continue healthy shards
  - Cap alert volume via buckets
- If billing/usage confidence is low:
  - **Do not debit** until parent terminal state + idempotency check passes
  - Console still shows official list vs payable only from committed fields
- If frontend/backend versions are incompatible:
  - Roll back to last stable image A (see release-command-log); console must keep reading `/console` additive fields only

### Success definition for two weeks

Monday 9:00 10GB / 5M-row upload finishes AI-assisted parent report within 2 hours at ≥95% row success, console shows progress + failure buckets + unambiguous cost labels, and prepaid debit happens at most once per parent job.
