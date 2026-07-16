/**
 * Characterization / contract tests for customer console cost + reviewed-result semantics.
 * Run: pnpm --filter legacy-app test
 */
import assert from 'node:assert/strict';
import type { AnalysisJob } from '@senior-challenge/shared-types';
import { createTeamBillingSnapshot } from '@senior-challenge/shared-types';
import { toConsoleAnalysisJob } from '../src/analysis/analysis-contract';

const BILLING = createTeamBillingSnapshot();

function baseJob(overrides: Partial<AnalysisJob> = {}): AnalysisJob {
    return {
        jobId: 'job-acme-001',
        userId: 'acme-team',
        dataUrl: 'https://example.com/acme-qbr.csv',
        status: 'COMPLETED',
        demographics: {
            ageRange: '25-34',
            location: 'US',
            interests: ['travel'],
            confidence: 0.85,
        },
        ...BILLING,
        createdAt: '2026-07-16T00:00:00.000Z',
        updatedAt: '2026-07-16T00:05:00.000Z',
        completedAt: '2026-07-16T00:05:00.000Z',
        ...overrides,
    };
}

function testOfficialAndPayableStaySeparate(): void {
    const response = toConsoleAnalysisJob(baseJob({}));
    assert.equal(response.usage.snapshotAvailable, true);
    assert.equal(response.usage.officialUsageCostCents, 10000);
    assert.equal(response.usage.payablePrepaidDebitCents, 4000);
    assert.equal(response.usage.prepaidMultiplier, 0.4);
    assert.equal(response.usage.officialUsageCostLabel, 'Official usage cost');
    assert.equal(response.usage.payablePrepaidDebitLabel, 'Payable prepaid debit');
    assert.notEqual(
        response.usage.officialUsageCostLabel.toLowerCase(),
        'total usage cost',
    );
}

function testPersistedCostsAreNotRewritten(): void {
    const response = toConsoleAnalysisJob(
        baseJob({
            officialUsageCostCents: 10000,
            payablePrepaidDebitCents: 4000,
            prepaidMultiplier: 0.4,
        }),
    );
    assert.equal(response.usage.snapshotAvailable, true);
    assert.equal(response.usage.officialUsageCostCents, 10000);
    assert.equal(response.usage.payablePrepaidDebitCents, 4000);
}

function testQueuedJobDoesNotShowDefaultCosts(): void {
    const pending = toConsoleAnalysisJob(
        baseJob({
            status: 'PENDING',
            officialUsageCostCents: undefined,
            payablePrepaidDebitCents: undefined,
            prepaidMultiplier: undefined,
            demographics: undefined,
            completedAt: undefined,
        }),
    );
    assert.equal(pending.status, 'queued');
    assert.equal(pending.usage.snapshotAvailable, false);
    assert.equal(pending.usage.officialUsageCostCents, 0);
    assert.equal(pending.usage.payablePrepaidDebitCents, 0);
}

function testPreliminaryDemographicsHiddenUntilComplete(): void {
    const pending = toConsoleAnalysisJob(
        baseJob({
            status: 'PENDING',
            demographics: { ageRange: '18-24', confidence: 0.3 },
            officialUsageCostCents: undefined,
            payablePrepaidDebitCents: undefined,
            prepaidMultiplier: undefined,
            completedAt: undefined,
        }),
    );
    assert.equal(pending.status, 'queued');
    assert.equal(pending.reviewedResult.summary, 'No reviewed AI result is available yet.');
    assert.equal(pending.reviewedResult.confidence, 0);

    const complete = toConsoleAnalysisJob(baseJob({ status: 'COMPLETED' }));
    assert.equal(complete.status, 'complete');
    assert.equal(complete.usage.snapshotAvailable, true);
    assert.match(complete.reviewedResult.summary, /Age range 25-34/);
}

function testRetryIdempotencyKeyStableAndNoProviderLeak(): void {
    const failed = toConsoleAnalysisJob(
        baseJob({
            status: 'FAILED',
            error: 'provider timeout',
            demographics: undefined,
            officialUsageCostCents: undefined,
            payablePrepaidDebitCents: undefined,
            prepaidMultiplier: undefined,
            completedAt: undefined,
        }),
    );
    assert.equal(failed.retry.canRetry, true);
    assert.equal(failed.retry.idempotencyKey, 'analysis:job-acme-001');
    assert.equal(failed.retry.lastError, 'provider timeout');
    assert.equal(failed.usage.snapshotAvailable, false);

    const json = JSON.stringify(failed);
    assert.equal(json.includes('slave1@test.com'), false);
    assert.equal(json.includes('providerBalance'), false);
    assert.equal(json.includes('routingWeight'), false);
    assert.equal(json.includes('prompt'), false);
}

function testStatusMapping(): void {
    assert.equal(toConsoleAnalysisJob(baseJob({ status: 'PROCESSING' })).status, 'running');
    assert.equal(toConsoleAnalysisJob(baseJob({ status: 'PARTIAL' })).status, 'partial');
    assert.equal(toConsoleAnalysisJob(baseJob({ status: 'RETRYING' })).status, 'retrying');
}

function testBillingSnapshotHelperMatchesTicket(): void {
    assert.equal(BILLING.officialUsageCostCents, 10000);
    assert.equal(BILLING.payablePrepaidDebitCents, 4000);
    assert.equal(BILLING.prepaidMultiplier, 0.4);
}

const tests: Array<[string, () => void]> = [
    ['official vs payable labels with persisted snapshot', testOfficialAndPayableStaySeparate],
    ['persisted cost cents are preserved', testPersistedCostsAreNotRewritten],
    ['queued job hides costs until worker persists snapshot', testQueuedJobDoesNotShowDefaultCosts],
    ['reviewed result gated until COMPLETED', testPreliminaryDemographicsHiddenUntilComplete],
    ['retry idempotency key; no provider metadata leak', testRetryIdempotencyKeyStableAndNoProviderLeak],
    ['console status mapping', testStatusMapping],
    ['billing snapshot helper matches ticket arithmetic', testBillingSnapshotHelperMatchesTicket],
];

let failed = 0;
for (const [name, run] of tests) {
    try {
        run();
        console.log(`PASS ${name}`);
    } catch (error) {
        failed += 1;
        console.error(`FAIL ${name}`);
        console.error(error);
    }
}

if (failed > 0) {
    console.error(`\n${failed} test(s) failed`);
    process.exitCode = 1;
} else {
    console.log(`\n${tests.length} test(s) passed`);
}
