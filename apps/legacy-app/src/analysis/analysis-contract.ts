import type {
    AnalysisJob,
    AnalysisJobApiResponse,
    ConsoleAnalysisStatus,
    ReviewedAiResult,
    UsageCostDisplay,
} from '@senior-challenge/shared-types';
import { hasBillingSnapshot } from '@senior-challenge/shared-types';

export function toConsoleAnalysisJob(job: AnalysisJob): AnalysisJobApiResponse {
    return {
        id: job.jobId,
        userId: job.userId,
        sourceDataUrl: job.dataUrl,
        status: toConsoleStatus(job.status),
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
        completedAt: job.completedAt,
        usage: toUsageCostDisplay(job),
        reviewedResult: toReviewedResult(job),
        retry: {
            canRetry: job.status === 'FAILED' || job.status === 'PARTIAL',
            idempotencyKey: `analysis:${job.jobId}`,
            lastError: job.error,
        },
    };
}

function toConsoleStatus(status: AnalysisJob['status']): ConsoleAnalysisStatus {
    switch (status) {
        case 'PENDING':
            return 'queued';
        case 'PROCESSING':
            return 'running';
        case 'PARTIAL':
            return 'partial';
        case 'FAILED':
            return 'failed';
        case 'RETRYING':
            return 'retrying';
        case 'COMPLETED':
            return 'complete';
    }
}

function toUsageCostDisplay(job: AnalysisJob): UsageCostDisplay {
    const labels = {
        officialUsageCostLabel: 'Official usage cost',
        payablePrepaidDebitLabel: 'Payable prepaid debit',
    };

    // 未持久化计费快照时不展示金额，避免 queued 任务被默认值误导成已扣费
    if (!hasBillingSnapshot(job)) {
        return {
            snapshotAvailable: false,
            officialUsageCostCents: 0,
            payablePrepaidDebitCents: 0,
            prepaidMultiplier: 0,
            ...labels,
        };
    }

    return {
        snapshotAvailable: true,
        officialUsageCostCents: job.officialUsageCostCents!,
        payablePrepaidDebitCents: job.payablePrepaidDebitCents!,
        prepaidMultiplier: job.prepaidMultiplier!,
        ...labels,
    };
}

function toReviewedResult(job: AnalysisJob): ReviewedAiResult {
    // 仅 COMPLETED 任务可对客户展示 reviewed 结果，避免 create 路径的 preliminary demographics 被当成官方洞察
    if (job.status !== 'COMPLETED') {
        return {
            summary: 'No reviewed AI result is available yet.',
            confidence: 0,
        };
    }

    const demographics = job.demographics;
    if (!demographics) {
        return {
            summary: 'No reviewed AI result is available yet.',
            confidence: 0,
        };
    }

    const segments = [
        demographics.ageRange ? `Age range ${demographics.ageRange}` : undefined,
        demographics.location ? `location ${demographics.location}` : undefined,
        demographics.interests?.length ? `interests ${demographics.interests.join(', ')}` : undefined,
    ].filter((segment): segment is string => Boolean(segment));

    return {
        summary: segments.length > 0 ? segments.join('; ') : 'Reviewed audience insight is available.',
        confidence: demographics.confidence ?? 0,
        reviewedAt: job.completedAt,
    };
}
